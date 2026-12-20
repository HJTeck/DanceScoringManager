// Fills a running hub with demo data and checks permissions end to end.
// Usage: node scripts/demo.js <adminPin> [hubUrl]
import WebSocket from 'ws';
import { newId } from '../shared/model.js';

const PIN = process.argv[2];
const HUB = process.argv[3] || 'http://localhost:8080';
if (!PIN) { console.log('Usage: node scripts/demo.js <adminPin> [hubUrl]'); process.exit(1); }

const post = async (path, body, token) => (await fetch(HUB + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) }, body: JSON.stringify(body) })).json();
const get = async (path, token) => (await fetch(HUB + path, { headers: { 'x-token': token } })).json();

function connect(token) {
  return new Promise((resolve) => {
    const ws = new WebSocket(HUB.replace('http', 'ws') + '/ws?token=' + token);
    const c = { ws, state: null, pending: new Map() };
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.type === 'hello') { c.state = m.state; resolve(c); }
      if (m.type === 'ack') for (const r of m.results) { c.pending.get(r.id)?.(r); c.pending.delete(r.id); }
    });
    c.send = (type, payload) => new Promise((res) => {
      const id = newId('op_');
      c.pending.set(id, res);
      ws.send(JSON.stringify({ type: 'ops', ops: [{ id, type, payload, ts: Date.now() }] }));
    });
  });
}

const { token } = await post('/api/login', { pin: PIN });
if (!token) throw new Error('Wrong PIN');
const admin = await connect(token);
const put = (coll, value, id = newId()) => admin.send('entity.put', { coll, id, value: { createdAt: Date.now(), ...value } }).then(() => id);

const eventId = await put('events', { name: 'Demo Dance Championship', date: '2027-06-12' });
const judges = [];
for (const name of ['Alex', 'Mei', 'Ravi']) judges.push(await put('judges', { eventId, name }));
const crit = ['Choreography', 'Technique', 'Musicality', 'Performance'].map((name) => ({ id: newId('k_'), name, max: 10 }));
const catId = await put('categories', { eventId, name: 'Open Showcase', type: 'showcase', step: 0.25, judgeIds: judges, criteria: crit, order: [] });
const crews = ['Rhythm Nation', 'Urban Pulse', 'Kinetic Crew', 'Night Shift', 'Groove Theory', 'Flow State'];
const parts = [];
for (const [i, name] of crews.entries()) parts.push(await put('participants', { categoryId: catId, number: i + 1, name, crew: ['KL', 'Penang', 'JB', 'Ipoh', 'Melaka', 'Kuching'][i] }));
await admin.send('entity.patch', { coll: 'categories', id: catId, patch: { order: parts } });

const links = await get('/api/links', token);
const judgeLinks = links.links.filter((l) => l.role === 'judge' && judges.includes(l.judgeId));
const tokOf = (l) => l.url.split('/join/')[1];

// Judges score everyone except the last participant for the last judge (to show a missing sheet).
for (const [ji, l] of judgeLinks.entries()) {
  const j = await connect(tokOf(l));
  for (const [pi, pid] of parts.entries()) {
    if (ji === judgeLinks.length - 1 && pi === parts.length - 1) continue;
    for (const k of crit) {
      const base = 6 + ((pi * 7 + ji * 3 + crit.indexOf(k)) % 16) * 0.25;
      await j.send('score.set', { categoryId: catId, judgeId: l.judgeId, participantId: pid, criterionId: k.id, value: base });
    }
    await j.send('score.submit', { categoryId: catId, judgeId: l.judgeId, participantId: pid, submitted: true });
  }
  if (ji === 0) {
    const r1 = await j.send('score.set', { categoryId: catId, judgeId: judgeLinks[1].judgeId, participantId: parts[0], criterionId: crit[0].id, value: 5 });
    console.log('Judge scoring for another judge ->', r1.error ? 'REJECTED ✓ (' + r1.error + ')' : 'ACCEPTED ✗');
    const r2 = await j.send('score.set', { categoryId: catId, judgeId: l.judgeId, participantId: parts[0], criterionId: crit[0].id, value: 7.3 });
    console.log('Score 7.3 (not a 0.25 step)   ->', r2.error ? 'REJECTED ✓' : 'ACCEPTED ✗');
    const visible = Object.keys(j.state.scores).every((k) => k.includes('|' + l.judgeId + '|'));
    console.log('Judge sees only own scores    ->', visible ? 'YES ✓' : 'NO ✗');
  }
  j.ws.close();
}

const mon = await connect(tokOf(links.links.find((l) => l.role === 'monitor')));
const r3 = await mon.send('entity.patch', { coll: 'events', id: eventId, patch: { name: 'hacked' } });
console.log('Monitor trying to edit         ->', r3.error ? 'REJECTED ✓' : 'ACCEPTED ✗');
mon.ws.close();

// ---- Battle category: 12 dancers, audition scored by the whole panel ----
const battleCrit = [{ id: newId('k_'), name: 'Overall', max: 10 }];
const battleId = await put('categories', { eventId, name: '1v1 Breaking', type: 'battle', auditionMode: 'panel', step: 0.25, judgeIds: judges, criteria: battleCrit, order: [] });
const bboys = ['B-Boy Zed', 'B-Girl Luna', 'Kid Rock-It', 'Spin Doctor', 'Flare Max', 'Toprock Tina', 'Freeze Frame', 'Windmill Wu', 'Power Pete', 'Style Sam', 'Footwork Fay', 'Head Hunter'];
const battleParts = [];
for (const [i, name] of bboys.entries()) battleParts.push(await put('participants', { categoryId: battleId, number: 100 + i + 1, name, crew: '' }));
await admin.send('entity.patch', { coll: 'categories', id: battleId, patch: { order: battleParts } });
for (const [ji, jid] of judges.entries()) {
  for (const [pi, pid] of battleParts.entries()) {
    await admin.send('score.set', { categoryId: battleId, judgeId: jid, participantId: pid, criterionId: battleCrit[0].id, value: 5 + ((pi * 5 + ji * 2) % 20) * 0.25 });
    await admin.send('score.submit', { categoryId: battleId, judgeId: jid, participantId: pid, submitted: true });
  }
}

// ---- 7 to Smoke: 8 dancers, first to 7, 10-minute limit ----
const smokeId = await put('categories', { eventId, name: '7 to Smoke', type: 'smoke', judgeIds: judges, pointsToWin: 7, timeLimitMin: 10, order: [] });
const smokers = [];
for (const [i, name] of ['Ace', 'Blaze', 'Cypher', 'Drift', 'Echo', 'Fury', 'Ghost', 'Halo'].entries()) smokers.push(await put('participants', { categoryId: smokeId, number: 201 + i, name, crew: '' }));
await admin.send('entity.patch', { coll: 'categories', id: smokeId, patch: { order: smokers } });

await admin.send('stage.set', { categoryId: catId, currentId: parts[2], nextId: parts[3] });
await admin.send('display.set', { eventId, patch: { mode: 'ranking', categoryId: catId, revealCount: 3 } });
admin.ws.close();
console.log('\nDemo data loaded.');
