// Cloud copy: the hub pushes every change to the online mirror in the background.
// The hub stays the source of truth: if the internet drops, the event carries on and the
// mirror catches up when the connection is back.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BATCH = 300;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export class CloudLink {
  constructor(store, dataDir) {
    this.store = store;
    this.uploads = path.join(dataDir, 'uploads');
    this.file = path.join(dataDir, 'cloud.json');
    this.cfg = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : {};
    if (!this.cfg.hubId) { this.cfg.hubId = crypto.randomBytes(8).toString('hex'); this.save(); }
    this.status = { state: 'off', lastOk: null, error: null, pending: 0, cloudSeq: null };
    this.failures = 0;
    store.listeners.add(() => this.kick(300));
    setInterval(() => this.kick(0), 30000); // heartbeat: also notices a reset or new cloud
    this.kick(0);
  }

  save() { fs.writeFileSync(this.file, JSON.stringify(this.cfg, null, 2)); }

  get enabled() { return Boolean(this.cfg.url && this.cfg.key && !this.cfg.paused); }

  configure({ url, key, paused }) {
    if (url !== undefined) this.cfg.url = String(url).trim().replace(/\/+$/, '');
    if (key !== undefined && key !== '') this.cfg.key = String(key).trim();
    if (paused !== undefined) this.cfg.paused = Boolean(paused);
    this.save();
    this.status = { state: this.enabled ? 'connecting' : 'off', lastOk: null, error: null, pending: 0, cloudSeq: null };
    this.failures = 0;
    this.kick(0);
  }

  info() {
    return { url: this.cfg.url || '', hasKey: Boolean(this.cfg.key), paused: Boolean(this.cfg.paused), ...this.status, pending: this.pendingCount() };
  }

  pendingCount() {
    return this.status.cloudSeq === null ? this.store.log.length : this.store.opsAfter(this.status.cloudSeq).length;
  }

  // Read-only links that should work on the cloud too (stored there only as hashes).
  viewers() {
    return { [sha256(this.store.tokenFor('monitor'))]: 'monitor', [sha256(this.store.tokenFor('display'))]: 'display' };
  }

  kick(delay) {
    if (!this.enabled) { this.status.state = 'off'; return; }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(), delay);
  }

  async call(pathname, { method = 'GET', body, type = 'application/json' } = {}) {
    const res = await fetch(this.cfg.url + pathname, {
      method,
      headers: { authorization: `Bearer ${this.cfg.key}`, ...(body ? { 'content-type': type } : {}) },
      body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body,
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409) return data; // out of step: data.lastSeq says where to continue
    if (!res.ok) throw new Error(res.status === 401 ? 'Cloud key is wrong' : data.error || `Cloud replied ${res.status}`);
    return data;
  }

  async run() {
    if (this.running) { this.again = true; return; }
    this.running = true;
    this.again = false;
    try {
      const hub = `hubId=${this.cfg.hubId}`;
      const st = await this.call(`/api/mirror/status?${hub}`);
      let lastSeq = st.lastSeq || 0;

      // Photos, logos and slides the cloud doesn't have yet.
      const have = new Set(st.files || []);
      for (const name of fs.existsSync(this.uploads) ? fs.readdirSync(this.uploads) : []) {
        if (have.has(name)) continue;
        const ext = path.extname(name).slice(1).toLowerCase();
        const type = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }[ext] || 'application/octet-stream';
        await this.call(`/api/mirror/file/${encodeURIComponent(name)}`, { method: 'PUT', body: fs.readFileSync(path.join(this.uploads, name)), type });
      }

      // Changes, in order, in batches. Always send one push so viewer links and the clock stay current.
      let first = true;
      for (let guard = 0; guard < 10000; guard++) {
        const ops = this.store.opsAfter(lastSeq).slice(0, BATCH);
        if (!ops.length && !first) break;
        first = false;
        this.status = { ...this.status, state: 'syncing', cloudSeq: lastSeq };
        const r = await this.call('/api/mirror/push', { method: 'POST', body: { hubId: this.cfg.hubId, hubTime: Date.now(), viewers: this.viewers(), fromSeq: lastSeq, ops } });
        if (typeof r.lastSeq !== 'number') throw new Error('Unexpected reply from the cloud');
        if (r.lastSeq === lastSeq && ops.length && !r.conflict) throw new Error('Cloud did not accept changes');
        lastSeq = r.lastSeq;
        if (!ops.length) break;
      }
      this.failures = 0;
      this.status = { state: 'ok', lastOk: Date.now(), error: null, cloudSeq: lastSeq, pending: 0 };
      if (this.store.seq > lastSeq) this.again = true;
    } catch (e) {
      this.failures++;
      const code = e.cause?.code;
      const msg = e.name === 'TimeoutError' ? 'cloud did not answer in time'
        : ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT'].includes(code) || e.message === 'fetch failed'
          ? 'no internet, or the cloud address is wrong' : e.message;
      this.status = { ...this.status, state: 'error', error: msg };
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.run(), Math.min(60000, 2000 * 2 ** Math.min(this.failures, 5)));
    } finally {
      this.running = false;
      if (this.again) this.kick(100);
    }
  }
}
