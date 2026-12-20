// Cloud copy (Cloudflare Workers + one Durable Object with SQLite storage).
// The hub laptop pushes its change log here; this copy serves:
//   /live            public results page (only categories the admin published)
//   /m/<token>       remote monitor (read only, same link as the hub's monitor link)
//   /d/<token>       remote LED display
// Nothing can be changed here: all scoring happens on the hub.
import { DurableObject } from 'cloudflare:workers';
import { emptyState, apply, filterStateFor, opVisibleTo } from '../shared/model.js';

const CHUNK = 1024 * 1024; // files are stored in 1 MB pieces
const SNAPSHOT_EVERY = 200; // ops between saved snapshots (faster wake-up)
const READ_ONLY = 'This is the online copy (view only). Changes are made on the hub laptop.';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/ws' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) {
      return env.MIRROR.get(env.MIRROR.idFromName('main')).fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sameSecret(a, b) {
  if (!a || !b) return false;
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  return crypto.subtle.timingSafeEqual(new TextEncoder().encode(x), new TextEncoder().encode(y));
}

export class Mirror extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => this.load());
  }

  load() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS ops (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, json TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS hubs (hub_id TEXT PRIMARY KEY, last_seq INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS snapshot (k INTEGER PRIMARY KEY, upto INTEGER, json TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS files (name TEXT, idx INTEGER, type TEXT, data BLOB, PRIMARY KEY (name, idx))`);

    this.state = emptyState();
    this.upto = 0; // last ops.n included in this.state
    const snap = this.sql.exec(`SELECT upto, json FROM snapshot WHERE k = 1`).toArray()[0];
    if (snap) { this.state = JSON.parse(snap.json); this.upto = snap.upto; }
    for (const row of this.sql.exec(`SELECT n, json FROM ops WHERE n > ? ORDER BY n`, this.upto)) {
      try { this.state = apply(this.state, JSON.parse(row.json)); } catch { /* skip a bad op, never fail to start */ }
      this.upto = row.n;
    }
    this.sinceSnapshot = 0;
    this.seq = this.sql.exec(`SELECT COUNT(*) AS c FROM ops`).one().c;
    this.viewers = JSON.parse(this.meta('viewers') || '{}');
    this.clockOffset = Number(this.meta('clockOffset') || 0);
  }

  meta(k, v) {
    if (v === undefined) return this.sql.exec(`SELECT v FROM meta WHERE k = ?`, k).toArray()[0]?.v;
    this.sql.exec(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, k, v);
  }

  async actorFor(token) {
    if (token === 'public') return { role: 'public' };
    if (!token) return null;
    const role = this.viewers[await sha256(token)];
    return role ? { role } : null;
  }

  hello(actor) {
    return JSON.stringify({ type: 'hello', actor, seq: this.seq, serverTime: Date.now() + this.clockOffset, state: filterStateFor(this.state, actor) });
  }

  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname;

    if (p === '/ws') {
      if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      const token = url.searchParams.get('token') || '';
      const actor = await this.actorFor(token);
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      if (!actor) {
        server.close(4001, 'Invalid link');
      } else {
        server.serializeAttachment({ actor, tokenHash: token === 'public' ? null : await sha256(token) });
        server.send(this.hello(actor));
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    if (p === '/api/info') return json({ mode: 'cloud' });
    if (p === '/api/login') return json({ error: 'Admin works on the hub laptop only. This is the online copy.' }, 403);
    if (p === '/api/whoami') {
      const a = await this.actorFor(req.headers.get('x-token') || url.searchParams.get('token') || '');
      return a ? json(a) : json({ error: 'Link not valid on the online copy' }, 401);
    }

    if (p.startsWith('/uploads/')) {
      const name = decodeURIComponent(p.slice('/uploads/'.length));
      const rows = this.sql.exec(`SELECT type, data FROM files WHERE name = ? ORDER BY idx`, name).toArray();
      if (!rows.length) return new Response('Not found', { status: 404 });
      const parts = rows.map((r) => new Uint8Array(r.data));
      const body = new Uint8Array(parts.reduce((a, x) => a + x.length, 0));
      let o = 0;
      for (const x of parts) { body.set(x, o); o += x.length; }
      return new Response(body, { headers: { 'content-type': rows[0].type, 'cache-control': 'public, max-age=604800' } });
    }

    if (p.startsWith('/api/mirror/')) {
      const key = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
      if (!(await sameSecret(key, this.env.HUB_KEY))) return json({ error: 'Wrong cloud key' }, 401);
      return this.mirror(req, url);
    }

    return json({ error: 'Not found' }, 404);
  }

  async mirror(req, url) {
    const p = url.pathname;
    if (p === '/api/mirror/status') {
      const hubId = url.searchParams.get('hubId') || '';
      const lastSeq = this.sql.exec(`SELECT last_seq FROM hubs WHERE hub_id = ?`, hubId).toArray()[0]?.last_seq || 0;
      const files = this.sql.exec(`SELECT DISTINCT name FROM files`).toArray().map((r) => r.name);
      return json({ lastSeq, files });
    }

    if (p.startsWith('/api/mirror/file/') && req.method === 'PUT') {
      const name = decodeURIComponent(p.slice('/api/mirror/file/'.length));
      if (!/^[\w.-]+$/.test(name)) return json({ error: 'Bad file name' }, 400);
      const type = req.headers.get('content-type') || 'application/octet-stream';
      const buf = new Uint8Array(await req.arrayBuffer());
      this.sql.exec(`DELETE FROM files WHERE name = ?`, name);
      for (let i = 0, idx = 0; i < buf.length || idx === 0; i += CHUNK, idx++) {
        this.sql.exec(`INSERT INTO files (name, idx, type, data) VALUES (?, ?, ?, ?)`, name, idx, type, buf.slice(i, i + CHUNK));
      }
      return json({ ok: true });
    }

    if (p === '/api/mirror/push' && req.method === 'POST') {
      const body = await req.json();
      const hubId = String(body.hubId || '');
      const lastSeq = this.sql.exec(`SELECT last_seq FROM hubs WHERE hub_id = ?`, hubId).toArray()[0]?.last_seq || 0;

      if (body.viewers && typeof body.viewers === 'object') {
        const changed = JSON.stringify(body.viewers) !== JSON.stringify(this.viewers);
        this.viewers = body.viewers;
        if (changed) {
          this.meta('viewers', JSON.stringify(this.viewers));
          for (const ws of this.ctx.getWebSockets()) {
            const a = ws.deserializeAttachment();
            if (a?.tokenHash && !this.viewers[a.tokenHash]) ws.close(4001, 'Link reset');
          }
        }
      }
      if (body.hubTime) {
        this.clockOffset = Number(body.hubTime) - Date.now();
        this.meta('clockOffset', String(this.clockOffset));
      }

      const ops = Array.isArray(body.ops) ? body.ops : [];
      if (!ops.length) return json({ lastSeq });
      if (body.fromSeq !== lastSeq || ops[0].seq !== lastSeq + 1) return json({ lastSeq, conflict: true }, 409);

      const added = [];
      let seq = lastSeq;
      for (const op of ops) {
        if (op.seq !== seq + 1) break; // keep strict order; the hub resends from lastSeq
        seq = op.seq;
        const r = this.sql.exec(`INSERT OR IGNORE INTO ops (id, json) VALUES (?, ?) RETURNING n`, op.id, JSON.stringify(op)).toArray()[0];
        if (!r) continue; // already have it (same op from an earlier attempt)
        try { this.state = apply(this.state, op); } catch { /* keep going */ }
        this.upto = r.n;
        this.seq++;
        added.push(op);
      }
      this.sql.exec(`INSERT INTO hubs (hub_id, last_seq) VALUES (?, ?) ON CONFLICT(hub_id) DO UPDATE SET last_seq = excluded.last_seq`, hubId, seq);

      this.sinceSnapshot += added.length;
      if (this.sinceSnapshot >= SNAPSHOT_EVERY) this.saveSnapshot();
      this.broadcast(added);
      return json({ lastSeq: seq });
    }

    return json({ error: 'Not found' }, 404);
  }

  saveSnapshot() {
    const text = JSON.stringify(this.state);
    if (text.length > 7 * 1024 * 1024) return; // too big for one row: fall back to replaying ops
    this.sql.exec(`INSERT INTO snapshot (k, upto, json) VALUES (1, ?, ?) ON CONFLICT(k) DO UPDATE SET upto = excluded.upto, json = excluded.json`, this.upto, text);
    this.sinceSnapshot = 0;
  }

  broadcast(ops) {
    if (!ops.length) return;
    let publicMsg = null;
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (!a?.actor) continue;
      try {
        if (a.actor.role === 'public') {
          ws.send((publicMsg ||= this.hello({ role: 'public' })));
        } else {
          for (const op of ops) if (opVisibleTo(op, a.actor)) ws.send(JSON.stringify({ type: 'op', op }));
        }
      } catch { /* socket closing */ }
    }
  }

  webSocketMessage(ws, data) {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg.type === 'ops' && Array.isArray(msg.ops)) {
      ws.send(JSON.stringify({ type: 'ack', results: msg.ops.map((o) => ({ id: o?.id, error: READ_ONLY })) }));
    }
  }

  webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* already closed */ }
  }
}
