import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, apply, validate, filterStateFor, opVisibleTo } from './model.js';

let n = 0;
const run = (s, type, payload, actor = { role: 'admin' }) => {
  const op = { id: 'x' + ++n, type, payload, ts: 1 };
  const err = validate(s, op, actor);
  if (err) throw new Error(err);
  return apply(s, op);
};

function setup() {
  let s = emptyState();
  s = run(s, 'entity.put', { coll: 'events', id: 'e', value: { name: 'E', display: { mode: 'slides' } } });
  s = run(s, 'entity.put', { coll: 'judges', id: 'j1', value: { eventId: 'e', name: 'Ann' } });
  for (const c of ['c1', 'c2']) {
    s = run(s, 'entity.put', { coll: 'categories', id: c, value: { eventId: 'e', name: c, type: 'showcase', judgeIds: ['j1'], criteria: [{ id: 'k', name: 'K', max: 10 }] } });
    s = run(s, 'entity.put', { coll: 'participants', id: c + 'p', value: { categoryId: c, number: 1, name: 'P' } });
    s = run(s, 'score.set', { categoryId: c, judgeId: 'j1', participantId: c + 'p', criterionId: 'k', value: 7 });
  }
  return s;
}

test('public sees nothing until a category is published', () => {
  const pub = filterStateFor(setup(), { role: 'public' });
  assert.deepEqual(Object.keys(pub.events), []);
  assert.deepEqual(Object.keys(pub.categories), []);
  assert.deepEqual(pub.scores, {});
});

test('line-up shows dancers but no scores; results adds only that category\'s totals', () => {
  let s = setup();
  s = run(s, 'entity.patch', { coll: 'categories', id: 'c1', patch: { public: 'lineup' } });
  let pub = filterStateFor(s, { role: 'public' });
  assert.deepEqual(Object.keys(pub.categories), ['c1']);
  assert.deepEqual(Object.keys(pub.participants), ['c1p']);
  assert.deepEqual(pub.scores, {});
  assert.equal(pub.events.e.display, undefined);

  s = run(s, 'entity.patch', { coll: 'categories', id: 'c1', patch: { public: 'results' } });
  pub = filterStateFor(s, { role: 'public' });
  assert.deepEqual(pub.rankings.c1, [{ id: 'c1p', rank: 1, tie: false, total: 7 }]);
  assert.equal(pub.rankings.c2, undefined);
  // Who gave what never leaves, not even in the page's data.
  assert.deepEqual(pub.scores, {});
  assert.deepEqual(pub.judges, {});
  assert.ok(!JSON.stringify(pub).includes('j1') && !JSON.stringify(pub).includes('Ann'));
  assert.deepEqual(pub.votes, {});
  assert.deepEqual(pub.submits, {});
});

test('public cannot change anything and gets no raw ops', () => {
  const s = setup();
  const op = { id: 'z', type: 'score.set', payload: { categoryId: 'c1', judgeId: 'j1', participantId: 'c1p', criterionId: 'k', value: 1 } };
  assert.ok(validate(s, op, { role: 'public' }));
  assert.equal(opVisibleTo(op, { role: 'public' }), false);
});
