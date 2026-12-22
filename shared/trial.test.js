// Problems found by running a trial event; each must stay fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, apply, validate } from './model.js';
import { showcaseRanking, scoringChecks, pickQualifiers, mayFollowStage } from './scoring.js';
import { parseRoster, duplicateNumbers } from './roster.js';
import { describeOp } from './history.js';

const admin = { role: 'admin' };
let n = 0;
const check = (s, type, payload) => validate(s, { id: 'q', type, payload }, admin);
const run = (s, type, payload) => {
  const err = check(s, type, payload);
  if (err) throw new Error(err);
  return apply(s, { id: 'r' + ++n, type, payload, ts: 1 });
};
const patchCat = (s, patch) => run(s, 'entity.patch', { coll: 'categories', id: 'c', patch });

function setup(totals, cat = {}, judges = ['j1', 'j2', 'j3']) {
  let s = run(emptyState(), 'entity.put', { coll: 'events', id: 'e', value: { name: 'E' } });
  for (const j of judges) s = run(s, 'entity.put', { coll: 'judges', id: j, value: { eventId: 'e', name: 'Judge ' + j } });
  s = run(s, 'entity.put', { coll: 'categories', id: 'c', value: { eventId: 'e', name: 'Cat', type: 'battle', judgeIds: judges, criteria: [{ id: 'k', name: 'Tech', max: 40 }], ...cat } });
  totals.forEach((t, i) => {
    const id = 'p' + (i + 1);
    const { judge, scores } = Array.isArray(t) ? { scores: t } : typeof t === 'number' ? { scores: judges.map(() => t) } : t;
    s = run(s, 'entity.put', { coll: 'participants', id, value: { categoryId: 'c', number: i + 1, name: 'P' + (i + 1), auditionJudgeId: judge } });
    judges.forEach((j, k) => {
      const value = judge ? (j === judge ? scores[0] : null) : scores[k];
      if (value !== null && value !== undefined) s = run(s, 'score.set', { categoryId: 'c', judgeId: j, participantId: id, criterionId: 'k', value });
    });
  });
  return s;
}
const pick = (s, size) => pickQualifiers(showcaseRanking(s, 'c'), s.categories.c, size);

test('score sheet never jumps away from unsent, typed or chosen work', () => {
  const blank = { started: false, submitted: false };
  assert.equal(mayFollowStage({ sheet: blank }), true);
  assert.equal(mayFollowStage({ sheet: { started: true, submitted: true } }), true);
  assert.equal(mayFollowStage({ sheet: { started: true, submitted: false } }), false);
  assert.equal(mayFollowStage({ sheet: blank, typing: true }), false);
  assert.equal(mayFollowStage({ sheet: blank, chosen: true }), false);
});

test('auto-pick leaves a tie for the last place to the admin', () => {
  const r = pick(setup([36, 34, 32, 30, 30, 24]), 4);
  assert.deepEqual(r, { picked: ['p1', 'p2', 'p3'], contenders: ['p4', 'p5'], spots: 1 });
  // A tie inside the qualifying places changes nothing.
  assert.deepEqual(pick(setup([36, 30, 30, 20]), 3), { picked: ['p1', 'p2', 'p3'], contenders: [], spots: 0 });
  // Once the admin has set a tie order, it is used.
  const s = patchCat(setup([36, 34, 32, 30, 30, 24]), { tiebreak: { p5: 1 } });
  assert.deepEqual(pick(s, 4), { picked: ['p1', 'p2', 'p3', 'p5'], contenders: [], spots: 0 });
});

test('auto-pick with assigned judges: ties and uneven splits go to the admin', () => {
  const g = (judge, v) => ({ judge, scores: [v] });
  const cat = { auditionMode: 'assigned' };
  const even = setup([g('j1', 30), g('j2', 20), g('j1', 25), g('j2', 18), g('j1', 10)], cat, ['j1', 'j2']);
  assert.deepEqual(pick(even, 4), { picked: ['p1', 'p2', 'p3', 'p4'], contenders: [], spots: 0 });
  const tie = setup([g('j1', 30), g('j2', 20), g('j2', 20)], cat, ['j1', 'j2']);
  assert.deepEqual(pick(tie, 2), { picked: ['p1'], contenders: ['p2', 'p3'], spots: 1 });
  const uneven = setup([g('j1', 30), g('j2', 20), g('j3', 25), g('j1', 12), g('j2', 11), g('j3', 10)], cat);
  assert.deepEqual(pick(uneven, 4), { picked: ['p1', 'p2', 'p3'], contenders: ['p4', 'p5', 'p6'], spots: 1 });
});

test('dancers in a bracket or smoke queue cannot be deleted until it is removed', () => {
  let s = patchCat(setup([30, 20, 10]), { bracket: { id: 'b', size: 2, pairing: 'standard', seeds: ['p1', 'p2'] } });
  assert.match(check(s, 'entity.delete', { coll: 'participants', id: 'p1' }), /in the bracket/);
  assert.equal(check(s, 'entity.delete', { coll: 'participants', id: 'p3' }), null);
  s = patchCat(s, { bracket: null });
  assert.equal(check(s, 'entity.delete', { coll: 'participants', id: 'p1' }), null);

  s = patchCat(setup([30, 20]), { type: 'smoke' });
  s = run(s, 'smoke.set', { categoryId: 'c', start: { id: 'sm', queue: ['p1', 'p2'] } });
  assert.match(check(s, 'entity.delete', { coll: 'participants', id: 'p1' }), /queue/);
  s = run(s, 'smoke.set', { categoryId: 'c', clear: true });
  assert.equal(check(s, 'entity.delete', { coll: 'participants', id: 'p1' }), null);
});

test('a locked category protects everything the results depend on', () => {
  const s = patchCat(setup([30, 20]), { locked: true });
  const cat = (patch) => check(s, 'entity.patch', { coll: 'categories', id: 'c', patch });
  assert.match(cat({ criteria: [] }), /locked/);
  assert.match(cat({ judgeIds: ['j1'] }), /locked/);
  assert.match(cat({ step: 1 }), /locked/);
  assert.match(check(s, 'entity.delete', { coll: 'judges', id: 'j1' }), /locked/);
  assert.match(check(s, 'entity.delete', { coll: 'participants', id: 'p1' }), /locked/);
  assert.match(check(s, 'entity.put', { coll: 'participants', id: 'new', value: { categoryId: 'c', name: 'X' } }), /locked/);
  // Still allowed: unlock, publish, tie order, bracket, names, admin amendments.
  for (const ok of [{ locked: false }, { public: 'results' }, { tiebreak: { p1: 1 } }, { bracket: null }, { name: 'New' }]) assert.equal(cat(ok), null);
  assert.equal(check(s, 'entity.patch', { coll: 'participants', id: 'p1', patch: { name: 'Fixed spelling' } }), null);
  assert.equal(check(s, 'score.set', { categoryId: 'c', judgeId: 'j1', participantId: 'p1', criterionId: 'k', value: 5 }), null);
});

test('a criterion max cannot go below a score already given', () => {
  const s = setup([30]);
  const max = (m) => check(s, 'entity.patch', { coll: 'categories', id: 'c', patch: { criteria: [{ id: 'k', name: 'Tech', max: m }] } });
  assert.match(max(20), /already gave 30/);
  assert.equal(max(30), null);
});

test('only the odd judge out is flagged', () => {
  const c = scoringChecks(setup([[36, 11, 35.5]]), 'c');
  assert.deepEqual(['j1', 'j2', 'j3'].map((j) => c.cells[`${j}|p1`].outlier), [false, true, false]);
});

test('Excel paste: title row skipped, numbers kept, repeats reported', () => {
  const rows = parseRoster('No\tName\tCrew\n1\tStreet Kings\tKL\n2\tNova\tPenang\n2\tSoul Unit\tIpoh\n4\tMini Movers\t\n\nLate Entry');
  assert.deepEqual(rows.map((r) => [r.number, r.name, r.crew]), [[1, 'Street Kings', 'KL'], [2, 'Nova', 'Penang'], [2, 'Soul Unit', 'Ipoh'], [4, 'Mini Movers', ''], [5, 'Late Entry', '']]);
  assert.deepEqual(duplicateNumbers(rows), [{ number: 2, names: ['Nova', 'Soul Unit'] }]);
  assert.deepEqual(parseRoster('Name, Crew\nJane, KL', [7]), [{ number: 8, name: 'Jane', crew: 'KL' }]);
  assert.deepEqual(parseRoster('Crew\n\tAmy\tJB').map((r) => [r.number, r.name]), [[1, 'Crew'], [2, 'Amy']]);
});

test('history says who voted for whom', () => {
  const s = patchCat(setup([30, 20]), { bracket: { id: 'b', size: 2, pairing: 'standard', seeds: ['p1', 'p2'] } });
  const vote = { type: 'battle.vote', payload: { categoryId: 'c', matchId: 'b:r0m0', attempt: 1, judgeId: 'j1', choice: 'p2' } };
  assert.match(describeOp({ ...vote, actor: { role: 'judge', judgeId: 'j1' } }, s), /voted #2 P2 · .*#1 P1 vs #2 P2 \(extension round\)/);
  assert.match(describeOp({ ...vote, actor: admin }, s), /for judge Judge j1 \(hand signal\)/);
  assert.equal(describeOp({ type: 'entity.patch', payload: { coll: 'categories', id: 'c', patch: { locked: true } } }, s), 'Locked category Cat');
});
