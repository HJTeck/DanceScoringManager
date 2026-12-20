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
