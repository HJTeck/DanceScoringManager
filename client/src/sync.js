// Device-side sync: local copy (IndexedDB) + outbox + WebSocket to the hub.
// The page keeps working when Wi-Fi drops; queued changes are sent on reconnect.
import { useSyncExternalStore } from 'react';
import { apply, validate, newId } from '../../shared/model.js';

// ---- tiny IndexedDB key-value store ----
let dbp;
function db() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('dance-scoring', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function idbGet(key) {
  try {
    if (!window.indexedDB) return undefined;
    const d = await db();
    return await new Promise((res) => {
      const q = d.transaction('kv').objectStore('kv').get(key);
      q.onsuccess = () => res(q.result);
      q.onerror = () => res(undefined);
    });
  } catch { return undefined; }
}
async function idbSet(key, val) {
  try {
    const d = await db();
    d.transaction('kv', 'readwrite').objectStore('kv').put(val, key);
  } catch { /* storage unavailable: still works in memory */ }
}

// Hub clock, so timers show the same time on every device even if their clocks differ.
let clockOffset = 0;
export const hubNow = () => Date.now() + clockOffset;

function deviceId() {
  let id = localStorage.getItem('dsm.device');
  if (!id) localStorage.setItem('dsm.device', (id = newId('dev_')));
  return id;
}

class SyncClient {
  constructor(token) {
    this.token = token;
    this.listeners = new Set();
    this.confirmed = null;
    this.outbox = [];
    this.actor = null;
    this.status = 'connecting'; // connecting | online | offline | invalid
    this.notices = [];
    this.retry = 500;
    this.snap = this.makeSnap();
    this.init();
  }

  async init() {
    // Connect straight away; the local copy only matters if the hub is not reachable.
    this.outboxLoaded = false;
    this.connect();
    window.addEventListener('online', () => this.ws?.readyState !== 1 && this.connect());
    const saved = await Promise.race([idbGet('sync:' + this.token), new Promise((r) => setTimeout(r, 3000))]);
    if (saved) {
      // Keep unsent changes from last time (e.g. the tablet was reloaded while offline).
      const known = new Set(this.outbox.map((o) => o.id));
      const restored = (saved.outbox || []).filter((o) => !known.has(o.id));
      this.outbox = [...restored, ...this.outbox];
      if (!this.confirmed) { this.confirmed = saved.confirmed; this.actor = saved.actor; }
      if (restored.length) this.send(restored);
      this.recompute();
    }
    this.outboxLoaded = true;
    this.recompute();
  }

  connect() {
    clearTimeout(this.timer);
    try { this.ws?.close(); } catch { /* ignore */ }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws?token=${encodeURIComponent(this.token)}&device=${deviceId()}`);
    this.ws = ws;
    ws.onopen = () => { this.retry = 500; };
    ws.onmessage = (e) => this.onMessage(JSON.parse(e.data));
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      if (e.code === 4001) { this.status = 'invalid'; this.emit(); return; }
      this.status = 'offline';
      this.emit();
      this.timer = setTimeout(() => this.connect(), this.retry);
      this.retry = Math.min(this.retry * 2, 5000);
    };
  }

  onMessage(msg) {
    if (msg.type === 'hello') {
      if (msg.serverTime) clockOffset = msg.serverTime - Date.now();
      this.actor = msg.actor;
      this.confirmed = msg.state;
      this.status = 'online';
      if (this.outbox.length) this.send(this.outbox);
      this.recompute();
    } else if (msg.type === 'op') {
      this.confirmed = apply(this.confirmed, msg.op);
      this.outbox = this.outbox.filter((o) => o.id !== msg.op.id);
      this.recompute();
    } else if (msg.type === 'ack') {
      const done = new Set(msg.results.map((r) => r.id));
      for (const r of msg.results) if (r.error) this.notify(r.error, 'error');
      const before = this.outbox.length;
      this.outbox = this.outbox.filter((o) => !done.has(o.id));
      if (before !== this.outbox.length) this.recompute();
    }
  }

  send(ops) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ type: 'ops', ops }));
  }

  // Returns an error message, or null when the change was accepted locally.
  dispatch = (type, payload) => {
    const op = { id: newId('op_'), type, payload, ts: Date.now() };
    const state = this.snap.state;
    if (!state) return 'Not loaded yet';
    const err = validate(state, op, this.actor);
    if (err) { this.notify(err, 'error'); return err; }
    this.outbox.push(op);
    this.recompute();
    this.send([op]);
    return null;
  };

  notify(text, kind = 'info') {
    const n = { id: newId(), text, kind };
    this.notices = [...this.notices, n];
    this.emit();
    setTimeout(() => { this.notices = this.notices.filter((x) => x !== n); this.emit(); }, 4000);
  }

  recompute() {
    this.view = this.confirmed ? this.outbox.reduce((s, op) => { try { return apply(s, op); } catch { return s; } }, this.confirmed) : null;
    this.emit();
    if (!this.outboxLoaded) return; // never overwrite saved unsent changes before reading them
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => idbSet('sync:' + this.token, { confirmed: this.confirmed, outbox: this.outbox, actor: this.actor }), 300);
  }

  makeSnap() {
    return { state: this.view || null, actor: this.actor, status: this.status, pending: this.outbox.length, notices: this.notices, dispatch: this.dispatch, token: this.token };
  }

  emit() {
    this.snap = this.makeSnap();
    for (const l of this.listeners) l();
  }

  subscribe = (l) => { this.listeners.add(l); return () => this.listeners.delete(l); };
  getSnapshot = () => this.snap;
}

const clients = new Map();
export function getClient(token) {
  if (!clients.has(token)) clients.set(token, new SyncClient(token));
  return clients.get(token);
}

export function useSync(token) {
  const c = getClient(token);
  return useSyncExternalStore(c.subscribe, c.getSnapshot);
}

// ---- simple REST helpers ----
export async function api(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: { ...(token ? { 'x-token': token } : {}), ...(body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}) },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export async function uploadImage(file, token) {
  const fd = new FormData();
  fd.append('file', file);
  return (await api('/api/upload', { token, method: 'POST', body: fd })).url;
}
