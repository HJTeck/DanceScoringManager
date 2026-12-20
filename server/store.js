// Persistent store: append-only op log + secrets file. State = replay of the log.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { emptyState, apply, validate } from '../shared/model.js';

export class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
    this.logFile = path.join(dir, 'oplog.jsonl');
    this.secretsFile = path.join(dir, 'secrets.json');
    this.state = emptyState();
    this.seq = 0;
    this.seen = new Set();
    this.log = []; // every op in order, for the cloud copy
    this.listeners = new Set();
    this.load();
  }

  load() {
    if (fs.existsSync(this.logFile)) {
      const lines = fs.readFileSync(this.logFile, 'utf8').split('\n');
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const op = JSON.parse(line);
          this.state = apply(this.state, op);
          this.seq = Math.max(this.seq, op.seq);
          this.seen.add(op.id);
          this.log.push(op);
        } catch {
          // A half-written last line after a power cut is skipped, never fatal.
        }
      }
    }
    if (fs.existsSync(this.secretsFile)) {
      this.secrets = JSON.parse(fs.readFileSync(this.secretsFile, 'utf8'));
    } else {
      this.secrets = { adminPin: process.env.ADMIN_PIN || String(crypto.randomInt(100000, 999999)), tokens: {} };
      this.saveSecrets();
    }
  }

  saveSecrets() {
    fs.writeFileSync(this.secretsFile, JSON.stringify(this.secrets, null, 2));
  }

  // Returns { op } on success (op now has seq + ts), { duplicate: true } or { error }.
  commit(raw, actor) {
    if (!raw?.id || !raw?.type) return { error: 'Malformed operation' };
    if (this.seen.has(raw.id)) return { duplicate: true };
    const op = {
      id: String(raw.id),
      type: raw.type,
      payload: raw.payload || {},
      actor: { role: actor.role, judgeId: actor.judgeId, device: actor.device },
      clientTs: raw.ts,
      ts: Date.now(),
    };
    const error = validate(this.state, op, actor);
    if (error) return { error };
    op.seq = ++this.seq;
    fs.appendFileSync(this.logFile, JSON.stringify(op) + '\n');
    this.state = apply(this.state, op);
    this.seen.add(op.id);
    this.log.push(op);
    for (const l of this.listeners) l(op);
    return { op };
  }

  // ---- tokens: each device link carries a token that maps to a role ----
  tokenFor(role, extra = {}) {
    const key = role === 'judge' ? `judge:${extra.judgeId}` : role;
    const found = Object.entries(this.secrets.tokens).find(([, v]) => v.key === key);
    if (found) return found[0];
    const t = crypto.randomBytes(12).toString('base64url');
    this.secrets.tokens[t] = { key, role, ...extra };
    this.saveSecrets();
    return t;
  }

  resetToken(role, extra = {}) {
    const key = role === 'judge' ? `judge:${extra.judgeId}` : role;
    for (const [t, v] of Object.entries(this.secrets.tokens)) if (v.key === key) delete this.secrets.tokens[t];
    this.saveSecrets();
    return this.tokenFor(role, extra);
  }

  actorFor(token) {
    const v = this.secrets.tokens[token];
    if (!v) return null;
    if (v.role === 'judge' && !this.state.judges[v.judgeId]) return null;
    return { role: v.role, judgeId: v.judgeId };
  }

  opsAfter(seq) {
    // log is in seq order; find the first op after `seq`
    let lo = 0, hi = this.log.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.log[mid].seq <= seq) lo = mid + 1; else hi = mid; }
    return this.log.slice(lo);
  }

  history(limit = 300) {
    if (!fs.existsSync(this.logFile)) return [];
    const lines = fs.readFileSync(this.logFile, 'utf8').trim().split('\n').filter(Boolean);
    return lines.slice(-limit).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
  }
}
