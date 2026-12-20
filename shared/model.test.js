import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, apply, validate, filterStateFor } from './model.js';
import { showcaseRanking, scoringChecks } from './scoring.js';

const admin = { role: 'admin' };
let seq = 0;
const run = (s, type, payload, actor = admin) => {
  const op = { id: 'o' + ++seq, type, payload, ts: 1 };
  const err = validate(s, op, actor);
  if (err) throw new Error(err);
  return apply(s, op);
};

function setup() {
  let s = emptyState();
  s = run(s, 'entity.put', { coll: 'events', id: 'e1', value: { name: 'Ev' } });
  s = run(s, 'entity.put', { coll: 'judges', id: 'j1', value: { eventId: 'e1', name: 'A' } });
  s = run(s, 'entity.put', { coll: 'judges', id: 'j2', value: { eventId: 'e1', name: 'B' } });
  s = run(s, 'entity.put', {
    coll: 'categories', id: 'c1',
    value: { eventId: 'e1', name: 'Show', type: 'showcase', step: 0.25, judgeIds: ['j1', 'j2'], criteria: [{ id: 'k1', name: 'Tech', max: 10 }, { id: 'k2', name: 'Chor', max: 10 }] },
  });
  for (const [id, n] of [['p1', 1], ['p2', 2], ['p3', 3]]) {
    s = run(s, 'entity.put', { coll: 'participants', id, value: { categoryId: 'c1', number: n, name: 'P' + n } });
  }
  return s;
}

const sc = (s, j, p, k, value) => run(s, 'score.set', { categoryId: 'c1', judgeId: j, participantId: p, criterionId: k, value }, { role: 'judge', judgeId: j });

test('judges can only score themselves, in 0.25 steps, within max', () => {
  let s = setup();
  s = sc(s, 'j1', 'p1', 'k1', 7.75);
  assert.throws(() => run(s, 'score.set', { categoryId: 'c1', judgeId: 'j2', participantId: 'p1', criterionId: 'k1', value: 5 }, { role: 'judge', judgeId: 'j1' }));
  assert.throws(() => sc(s, 'j1', 'p1', 'k1', 7.3));
  assert.throws(() => sc(s, 'j1', 'p1', 'k1', 11));
  assert.throws(() => run(s, 'entity.patch', { coll: 'events', id: 'e1', patch: { name: 'x' } }, { role: 'monitor' }));
});

test('lock blocks judges but not admin', () => {
  let s = setup();
  s = run(s, 'entity.patch', { coll: 'categories', id: 'c1', patch: { locked: true } });
  assert.throws(() => sc(s, 'j1', 'p1', 'k1', 5));
  s = run(s, 'score.set', { categoryId: 'c1', judgeId: 'j1', participantId: 'p1', criterionId: 'k1', value: 5 });
  assert.equal(s.scores['c1|j1|p1|k1'], 5);
});

test('ranking sums all judges and flags ties until admin breaks them', () => {
  let s = setup();
  for (const j of ['j1', 'j2']) {
    s = sc(s, j, 'p1', 'k1', 8); s = sc(s, j, 'p1', 'k2', 8);
    s = sc(s, j, 'p2', 'k1', 9); s = sc(s, j, 'p2', 'k2', 9);
    s = sc(s, j, 'p3', 'k1', 9); s = sc(s, j, 'p3', 'k2', 9);
  }
  let r = showcaseRanking(s, 'c1');
  assert.deepEqual(r.map((x) => x.total), [36, 36, 32]);
  assert.equal(r[0].rank, 1); assert.equal(r[1].rank, 1); assert.ok(r[0].tie);
  s = run(s, 'entity.patch', { coll: 'categories', id: 'c1', patch: { tiebreak: { p3: 1, p2: 2 } } });
  r = showcaseRanking(s, 'c1');
  assert.deepEqual(r.map((x) => [x.participant.id, x.rank, x.tie]), [['p3', 1, false], ['p2', 2, false], ['p1', 3, false]]);
});

test('outlier detection and judge privacy filter', () => {
  let s = setup();
  s = sc(s, 'j1', 'p1', 'k1', 9); s = sc(s, 'j1', 'p1', 'k2', 9);
  s = sc(s, 'j2', 'p1', 'k1', 2); s = sc(s, 'j2', 'p1', 'k2', 2);
  const chk = scoringChecks(s, 'c1');
  assert.ok(chk.cells['j2|p1'].outlier);
  const f = filterStateFor(s, { role: 'judge', judgeId: 'j1' });
  assert.ok(Object.keys(f.scores).every((k) => k.includes('|j1|')));
});

test('deleting a category cascades', () => {
  let s = setup();
  s = sc(s, 'j1', 'p1', 'k1', 5);
  s = run(s, 'entity.delete', { coll: 'categories', id: 'c1' });
  assert.equal(Object.keys(s.participants).length, 0);
  assert.equal(Object.keys(s.scores).length, 0);
});
