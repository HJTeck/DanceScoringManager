// Dance Scoring Manager hub. Run: npm start  (builds the app, then serves it)
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { Store } from './store.js';
import { CloudLink } from './cloud.js';
import { filterStateFor, opVisibleTo, newId } from '../shared/model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8080);
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const store = new Store(DATA);
const cloud = new CloudLink(store, DATA);

const app = express();
app.use(express.json({ limit: '2mb' }));

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

// 'public' is the open results page: anyone may watch, nobody may change anything.
const actorFor = (token) => (token === 'public' ? { role: 'public' } : store.actorFor(token));
const auth = (req) => actorFor(req.get('x-token') || req.query.token || '');
const adminOnly = (req, res, next) => (auth(req)?.role === 'admin' ? next() : res.status(403).json({ error: 'Admin only' }));

app.get('/api/info', (req, res) => res.json({ mode: 'hub' }));

app.post('/api/login', (req, res) => {
  if (String(req.body?.pin || '') !== String(store.secrets.adminPin)) return res.status(401).json({ error: 'Wrong PIN' });
  res.json({ token: store.tokenFor('admin'), role: 'admin' });
});

app.get('/api/whoami', (req, res) => {
  const a = auth(req);
  return a ? res.json(a) : res.status(401).json({ error: 'Link not valid (maybe reset by admin)' });
});

// Join links + QR codes for every role, for the admin's "Devices" screen.
app.get('/api/links', adminOnly, async (req, res) => {
  const hosts = lanAddresses();
  const base = req.query.base || `http://${hosts[0] || 'localhost'}:${PORT}`;
  const make = async (label, role, extra) => {
    const t = store.tokenFor(role, extra);
    const url = `${base}/join/${t}`;
    return { label, role, ...extra, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 240 }) };
  };
  const links = [await make('Monitor', 'monitor'), await make('MC / Host', 'mc'), await make('LED Display', 'display')];
  for (const j of Object.values(store.state.judges)) {
    const ev = store.state.events[j.eventId];
    links.push(await make(`Judge: ${j.name}${ev ? ` (${ev.name})` : ''}`, 'judge', { judgeId: j.id }));
  }
  res.json({ base, hosts: hosts.map((h) => `http://${h}:${PORT}`), links });
});

app.post('/api/links/reset', adminOnly, (req, res) => {
  const { role, judgeId } = req.body || {};
  store.resetToken(role, role === 'judge' ? { judgeId } : {});
  // Disconnect devices that used the old link.
  for (const c of clients) if (!actorFor(c.token)) c.ws.close(4001, 'Link reset');
  cloud.kick(0); // the cloud copy must stop accepting the old link too
  res.json({ ok: true });
});

// ---- cloud copy (public results link + remote monitor) ----
app.get('/api/cloud', adminOnly, async (req, res) => {
  const info = cloud.info();
  const out = { ...info };
  if (info.url) {
    const qr = (u) => QRCode.toDataURL(u, { margin: 1, width: 240 });
    out.links = [
      { label: 'Public results', url: `${info.url}/live` },
      { label: 'Remote monitor (private)', url: `${info.url}/m/${store.tokenFor('monitor')}` },
      { label: 'Remote LED display', url: `${info.url}/d/${store.tokenFor('display')}` },
    ];
    for (const l of out.links) l.qr = await qr(l.url);
  }
  res.json(out);
});
app.post('/api/cloud', adminOnly, (req, res) => {
  const { url, key, paused } = req.body || {};
  if (url !== undefined && url !== '' && !/^https?:\/\/[^\s]+$/.test(String(url).trim())) return res.status(400).json({ error: 'Cloud address must start with https://' });
  cloud.configure({ url, key, paused });
  res.json(cloud.info());
});

app.get('/api/history', adminOnly, (req, res) => res.json(store.history(Number(req.query.limit) || 300)));

app.get('/api/backup', adminOnly, (req, res) => {
  res.setHeader('Content-Disposition', `attachment; filename="scoring-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ exportedAt: new Date().toISOString(), seq: store.seq, state: store.state });
});

const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(DATA, 'uploads'),
    filename: (req, file, cb) => cb(null, newId() + path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '')),
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
});
app.post('/api/upload', adminOnly, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Images only, max 8 MB' });
  res.json({ url: `/uploads/${req.file.filename}` });
});
app.use('/uploads', express.static(path.join(DATA, 'uploads'), { maxAge: '7d' }));

// The built web app (single-page app: unknown paths fall back to index.html).
const DIST = path.join(ROOT, 'dist');
app.use(express.static(DIST));
app.get('*', (req, res) => {
  const index = path.join(DIST, 'index.html');
  if (fs.existsSync(index)) res.sendFile(index);
  else res.status(503).send('App not built yet. Run: npm start');
});

// ---------------- real-time sync ----------------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const clients = new Set();

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const token = url.searchParams.get('token') || '';
  const actor = actorFor(token);
  if (!actor) return ws.close(4001, 'Invalid link');
  const client = { ws, token, actor: { ...actor, device: url.searchParams.get('device') || '' } };
  clients.add(client);
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));

  ws.send(JSON.stringify({ type: 'hello', actor, seq: store.seq, serverTime: Date.now(), state: filterStateFor(store.state, actor) }));

  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg.type !== 'ops' || !Array.isArray(msg.ops)) return;
    const results = [];
    for (const raw of msg.ops) {
      const current = actorFor(token);
      if (!current) { results.push({ id: raw?.id, error: 'Link no longer valid' }); continue; }
      const r = store.commit(raw, { ...current, device: client.actor.device });
      if (r.op) {
        results.push({ id: r.op.id, ok: true, seq: r.op.seq });
        broadcast(r.op);
      } else if (r.duplicate) {
        results.push({ id: raw.id, ok: true, duplicate: true });
      } else {
        results.push({ id: raw?.id, error: r.error });
      }
    }
    ws.send(JSON.stringify({ type: 'ack', results }));
  });

  ws.on('close', () => clients.delete(client));
  ws.on('error', () => clients.delete(client));
});

let publicTimer = null;
function broadcast(op) {
  // Public pages get a fresh filtered snapshot (at most twice a second) instead of raw ops.
  if (!publicTimer) publicTimer = setTimeout(sendPublic, 500);
  for (const c of clients) {
    if (c.ws.readyState !== 1) continue;
    if (!opVisibleTo(op, c.actor)) continue;
    c.ws.send(JSON.stringify({ type: 'op', op }));
  }
}

function sendPublic() {
  publicTimer = null;
  let msg = null;
  for (const c of clients) {
    if (c.actor.role !== 'public' || c.ws.readyState !== 1) continue;
    msg ||= JSON.stringify({ type: 'hello', actor: { role: 'public' }, seq: store.seq, serverTime: Date.now(), state: filterStateFor(store.state, { role: 'public' }) });
    c.ws.send(msg);
  }
}

// Drop dead connections (tablet went to sleep, walked out of Wi-Fi range).
setInterval(() => {
  for (const c of clients) {
    if (!c.ws.isAlive) { c.ws.terminate(); clients.delete(c); continue; }
    c.ws.isAlive = false;
    c.ws.ping();
  }
}, 15000);

server.listen(PORT, '0.0.0.0', () => {
  const hosts = lanAddresses();
  console.log('\n  Dance Scoring Manager hub is running\n');
  console.log(`  On this laptop:   http://localhost:${PORT}`);
  for (const h of hosts) console.log(`  On other devices: http://${h}:${PORT}`);
  console.log(`\n  Admin PIN: ${store.secrets.adminPin}   (change it in data/secrets.json)`);
  console.log(`  Data folder: ${DATA}`);
  console.log(`  Cloud copy: ${cloud.enabled ? cloud.cfg.url : 'off (set it up in Admin → Devices & QR)'}\n`);
});
