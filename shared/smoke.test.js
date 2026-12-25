import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, apply, validate } from './model.js';
import { deriveSmoke, timerRemaining, tally } from './battle.js';

let n = 0;
const run = (s, type, payload, actor = { role: 'admin' }, ts = 1000) => {
  const op = { id: 's' + ++n, type, payload, ts };
  const err = validate(s, op, actor);
  if (err) throw new Error(err);
  return apply(s, op);
};

function setup(extra = {}) {
  let s = emptyState();
  s = run(s, 'entity.put', { coll: 'events', id: 'e', value: { name: 'E' } });
  for (const j of ['j1', 'j2', 'j3']) s = run(s, 'entity.put', { coll: 'judges', id: j, value: { eventId: 'e', name: j } });
  s = run(s, 'entity.put', { coll: 'categories', id: 'c', value: { eventId: 'e', name: '7 to Smoke', type: 'smoke', judgeIds: ['j1', 'j2', 'j3'], pointsToWin: 3, ...extra } });
  const ids = [];
  for (let i = 1; i <= 4; i++) { s = run(s, 'entity.put', { coll: 'participants', id: 'p' + i, value: { categoryId: 'c', number: i, name: 'P' + i } }); ids.push('p' + i); }
  return run(s, 'smoke.set', { categoryId: 'c', start: { id: 'sm', queue: ids } });
}
const win = (s, who) => run(s, 'smoke.result', { categoryId: 'c', matchId: deriveSmoke(s.categories.c).current.id, winner: who });

test('winner stays and scores, loser goes to the back', () => {
  let s = setup();
  let d = deriveSmoke(s.categories.c);
  assert.deepEqual([d.current.a, d.current.b], ['p1', 'p2']);
  s = win(s, 'p2');
  d = deriveSmoke(s.categories.c);
  assert.deepEqual(d.queue, ['p2', 'p3', 'p4', 'p1']);
  assert.equal(d.points.p2, 1);
  assert.throws(() => run(s, 'smoke.result', { categoryId: 'c', matchId: d.current.id, winner: 'p1' }));
  assert.throws(() => run(s, 'smoke.result', { categoryId: 'c', matchId: 'sm:s0', winner: 'p2' }));
});

test('first to the target wins; undo reverses', () => {
  let s = setup();
  s = win(s, 'p1'); s = win(s, 'p1'); s = win(s, 'p1');
  let d = deriveSmoke(s.categories.c);
  assert.equal(d.champion, 'p1');
  assert.equal(d.current, null);
  s = run(s, 'smoke.undo', { categoryId: 'c' });
  d = deriveSmoke(s.categories.c);
  assert.equal(d.champion, null);
  assert.equal(d.points.p1, 2);
});

test('time limit: timer start/pause and admin finish', () => {
  let s = setup({ timeLimitMin: 10 });
  s = run(s, 'smoke.set', { categoryId: 'c', timer: 'start' }, undefined, 1);
  assert.equal(timerRemaining(s.categories.c.smoke.timer, 60001), 540000);
  s = run(s, 'smoke.set', { categoryId: 'c', timer: 'pause' }, undefined, 120001);
  assert.equal(timerRemaining(s.categories.c.smoke.timer, 999999), 480000);
  s = win(s, 'p2');
  s = run(s, 'smoke.set', { categoryId: 'c', finished: { winner: 'p2', reason: 'time' } });
  assert.equal(deriveSmoke(s.categories.c).champion, 'p2');
});

test('smoke votes use the current battle only', () => {
  let s = setup();
  const m = deriveSmoke(s.categories.c).current;
  s = run(s, 'battle.live', { categoryId: 'c', live: { matchId: m.id, attempt: 0, open: true } });
  for (const j of ['j1', 'j2']) s = run(s, 'battle.vote', { categoryId: 'c', matchId: m.id, attempt: 0, judgeId: j, choice: 'p2' }, { role: 'judge', judgeId: j });
  s = run(s, 'battle.vote', { categoryId: 'c', matchId: m.id, attempt: 0, judgeId: 'j3', choice: 'p1' }, { role: 'judge', judgeId: 'j3' });
  assert.equal(tally(s, s.categories.c, m, 0).outcome, 'b');
  assert.throws(() => run(s, 'smoke.set', { categoryId: 'c', timer: 'start' }, { role: 'judge', judgeId: 'j1' }));
});

const queue = (s, action, participantId, actor) => run(s, 'smoke.queue', { categoryId: 'c', action, participantId }, actor);
const now = (s) => { const { current: m, queue: q } = deriveSmoke(s.categories.c); return [m.a, m.b, q.join(' ')]; };

test('skip: to the back without a point, for a challenger, a waiting dancer or the one staying on', () => {
  let s = win(setup(), 'p1'); // p1 p3 p4 p2
  s = queue(s, 'skip', 'p3');
  assert.deepEqual(now(s), ['p1', 'p4', 'p1 p4 p2 p3']);
  s = queue(s, 'skip', 'p1');
  assert.deepEqual(now(s), ['p4', 'p2', 'p4 p2 p3 p1']);
  const d = deriveSmoke(s.categories.c);
  assert.deepEqual([d.points.p1, d.points.p3, d.current.index, d.current.holds], [1, 0, 1, false]);
  assert.throws(() => queue(s, 'skip', 'p1'), /already last/);
  s = run(run(s, 'smoke.undo', { categoryId: 'c' }), 'smoke.undo', { categoryId: 'c' });
  assert.deepEqual(now(s), ['p1', 'p3', 'p1 p3 p4 p2']);
});

test('out and back: points are kept, two dancers must stay, only the admin may do it', () => {
  let s = win(setup(), 'p2'); // p2 p3 p4 p1
  s = queue(s, 'out', 'p2');
  let d = deriveSmoke(s.categories.c);
  assert.deepEqual([now(s)[2], d.out, d.standings[0]], ['p3 p4 p1', ['p2'], { id: 'p2', points: 1, out: true }]);
  assert.throws(() => queue(s, 'challenge', 'p2'), /not in the queue/);
  s = queue(s, 'out', 'p1');
  assert.throws(() => queue(s, 'out', 'p4'), /Only two/);
  s = queue(s, 'back', 'p2');
  assert.deepEqual([now(s)[2], deriveSmoke(s.categories.c).out], ['p3 p4 p2', ['p1']]);
  assert.throws(() => queue(s, 'back', 'p2'), /not out/);
  assert.throws(() => queue(s, 'skip', 'p3', { role: 'judge', judgeId: 'j1' }), /Only the admin/);
  assert.throws(() => queue(s, 'nonsense', 'p3'), /Unknown/);
});

test('choosing the challenger: the one who was next waits; votes for a replaced battle never count', () => {
  let s = win(setup(), 'p1'); // p1 p3 p4 p2
  const first = deriveSmoke(s.categories.c).current.id;
  s = run(s, 'battle.live', { categoryId: 'c', live: { matchId: first, attempt: 0, open: true, revealed: true } });
  const vote = (matchId) => { s = run(s, 'battle.vote', { categoryId: 'c', matchId, attempt: 0, judgeId: 'j1', choice: 'p1' }, { role: 'judge', judgeId: 'j1' }); };
  const cast = () => { const c = s.categories.c; return tally(s, c, deriveSmoke(c).current, 0).cast; };
  vote(first);
  s = queue(s, 'skip', 'p4'); // not in the battle: it carries on
  assert.deepEqual([cast(), s.categories.c.live.matchId], [1, first]);
  s = queue(s, 'challenge', 'p2');
  const c = s.categories.c, m = deriveSmoke(c).current;
  assert.deepEqual(now(s), ['p1', 'p2', 'p1 p2 p3 p4']);
  assert.deepEqual([cast(), c.live], [0, { matchId: m.id, attempt: 0, open: true, revealed: false }]);
  assert.notEqual(m.id, first);
  assert.throws(() => vote(first), /closed/);
  vote(m.id);
  s = run(s, 'smoke.undo', { categoryId: 'c' });
  assert.deepEqual([now(s).slice(0, 2), cast(), s.categories.c.live], [['p1', 'p3'], 0, null]);
  s = queue(s, 'challenge', 'p2');
  assert.equal(cast(), 0); // the undone battle's vote is gone
  s = win(s, 'p2');
  assert.deepEqual([now(s)[2], deriveSmoke(s.categories.c).points.p2], ['p2 p3 p4 p1', 1]);
});
