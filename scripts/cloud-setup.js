// One-time setup (and later updates) of the online copy on Cloudflare's free plan.
//   npm run cloud:setup
// 1. logs you in to Cloudflare (browser opens the first time)
// 2. builds the app and uploads it as a Cloudflare Worker
// 3. creates a secret "cloud key" so only your hub can send data to it
// 4. saves address + key in data/cloud.json, so the hub starts syncing on its next start
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const CFG = path.join(DATA, 'cloud.json');

const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  console.error(`\n  Cloudflare's tool needs Node.js 22 or newer (you have ${process.versions.node}).`);
  console.error('  Install the current LTS from https://nodejs.org (or: winget install OpenJS.NodeJS.LTS), open a new terminal, then run this again.\n');
  process.exit(1);
}

// One command string with shell: true (needed for npx on Windows; args here are fixed, never user input).
const run = (cmd, opts = {}) => spawnSync(cmd, { cwd: ROOT, encoding: 'utf8', shell: true, ...opts });
const wrangler = (args, opts = {}) => run(`npx wrangler ${args.join(' ')}`, opts);

function step(t) { console.log(`\n▶ ${t}`); }

step('Checking your Cloudflare login');
const who = wrangler(['whoami']);
if (/not authenticated|You are not logged in/i.test(who.stdout + who.stderr)) {
  console.log('  A browser window will open: log in (or sign up free) and click Allow.');
  const r = wrangler(['login'], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('  Login did not finish. Run this again.'); process.exit(1); }
}

step('Building the app');
const b = run('npx vite build', { stdio: 'inherit' });
if (b.status !== 0) process.exit(1);

step('Uploading to Cloudflare');
const out = await new Promise((resolve) => {
  // stdout is echoed live (wrangler may ask you to pick a workers.dev name the first time).
  const p = spawn('npx wrangler deploy', { cwd: ROOT, stdio: ['inherit', 'pipe', 'inherit'], shell: true });
  let text = '';
  p.stdout.on('data', (d) => { process.stdout.write(d); text += d; });
  p.on('close', (code) => resolve({ code, text }));
});
if (out.code !== 0) { console.error('\n  Upload failed (see the message above).'); process.exit(1); }
const url = (out.text.match(/https:\/\/[\w.-]+\.workers\.dev/) || [])[0];

fs.mkdirSync(DATA, { recursive: true });
const cfg = fs.existsSync(CFG) ? JSON.parse(fs.readFileSync(CFG, 'utf8')) : {};
if (url) cfg.url = url;
if (!cfg.key) {
  step('Creating the cloud key');
  const key = crypto.randomBytes(24).toString('base64url');
  const r = wrangler(['secret', 'put', 'HUB_KEY'], { input: key + '\n' });
  if (r.status !== 0) { console.error(r.stdout, r.stderr, '\n  Could not save the key on Cloudflare. Run this again.'); process.exit(1); }
  cfg.key = key;
}
fs.writeFileSync(CFG, JSON.stringify(cfg, null, 2));

console.log(`
  ✅ Online copy is ready.

  Address:    ${cfg.url || '(see the workers.dev address above)'}
  Public page: ${cfg.url ? cfg.url + '/live' : '<address>/live'}

  Saved in data/cloud.json. Restart the hub (npm run hub) and it starts syncing.
  If the hub runs on another laptop, enter this in Admin → Devices & QR → Online copy:
    Cloud address: ${cfg.url || ''}
    Cloud key:     ${cfg.key}
`);
