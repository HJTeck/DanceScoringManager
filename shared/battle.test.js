import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, apply, validate, publicState } from './model.js';
import { standardOrder, deriveBracket, tally, nextMatch } from './battle.js';
import { showcaseRanking, stageGroups, stageIds, stageLanes } from './scoring.js';

let n = 0;
const run = (s, type, payload, actor = { role: 'admin' }) => {
  const op = { id: 'b' + ++n, type, payload, ts: 1 };
  const err = validate(s, op, actor);
  if (err) throw new Error(err);
  return apply(s, op);
};

function setup(size = 4) {
  let s = emptyState();
  s = run(s, 'entity.put', { coll: 'events', id: 'e', value: { name: 'E' } });
  for (const j of ['j1', 'j2', 'j3']) s = run(s, 'entity.put', { coll: 'judges', id: j, value: { eventId: 'e', name: j } });
  s = run(s, 'entity.put', { coll: 'categories', id: 'c', value: { eventId: 'e', name: 'B', type: 'battle', judgeIds: ['j1', 'j2', 'j3'], criteria: [{ id: 'k', name: 'Overall', max: 10 }] } });
  const seeds = [];
  for (let i = 1; i <= size; i++) {
    s = run(s, 'entity.put', { coll: 'participants', id: 'p' + i, value: { categoryId: 'c', number: i, name: 'P' + i } });
    seeds.push('p' + i);
  }
  s = run(s, 'entity.patch', { coll: 'categories', id: 'c', patch: { bracket: { id: 'bk', size, pairing: 'standard', seeds }, results: {} } });
  return s;
}
const judge = (j) => ({ role: 'judge', judgeId: j });

test('standard seeding keeps top seeds apart', () => {
  assert.deepEqual(standardOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepEqual(standardOrder(4), [1, 4, 2, 3]);
});

test('bracket: 1 vs 4, 2 vs 3, winners advance, rounds named', () => {
  let s = setup(4);
  let br = deriveBracket(s.categories.c);
  assert.deepEqual(br.rounds.map((r) => r.name), ['Semi-final', 'Final']);
  const [m1, m2] = br.rounds[0].matches;
  assert.deepEqual([m1.a, m1.b, m2.a, m2.b], ['p1', 'p4', 'p2', 'p3']);
  s = run(s, 'battle.result', { categoryId: 'c', matchId: m1.id, winner: 'p4' });
  s = run(s, 'battle.result', { categoryId: 'c', matchId: m2.id, winner: 'p2' });
  br = deriveBracket(s.categories.c);
  assert.deepEqual([br.rounds[1].matches[0].a, br.rounds[1].matches[0].b], ['p4', 'p2']);
  assert.throws(() => run(s, 'battle.result', { categoryId: 'c', matchId: m1.id, winner: 'p2' }));
  // changing an earlier result clears the dependent final
  s = run(s, 'battle.result', { categoryId: 'c', matchId: br.rounds[1].matches[0].id, winner: 'p4' });
  assert.equal(deriveBracket(s.categories.c).champion, 'p4');
  s = run(s, 'battle.result', { categoryId: 'c', matchId: m1.id, winner: 'p1' });
  assert.equal(deriveBracket(s.categories.c).champion, null);
});

test('judges vote only when voting is open; majority wins; tie -> extension', () => {
  let s = setup(4);
  const m = nextMatch(deriveBracket(s.categories.c));
  const vote = (s, j, choice, attempt = 0) => run(s, 'battle.vote', { categoryId: 'c', matchId: m.id, attempt, judgeId: j, choice }, judge(j));
  assert.throws(() => vote(s, 'j1', 'p1'));
  s = run(s, 'battle.live', { categoryId: 'c', live: { matchId: m.id, attempt: 0, open: true, revealed: false } });
  s = vote(s, 'j1', 'p1');
  assert.throws(() => run(s, 'battle.vote', { categoryId: 'c', matchId: m.id, attempt: 0, judgeId: 'j2', choice: 'p1' }, judge('j1')));
  assert.throws(() => vote(s, 'j2', 'p9'));
  s = vote(s, 'j2', 'p4');
  assert.equal(tally(s, s.categories.c, m, 0).outcome, null);
  s = vote(s, 'j3', 'tie');
  assert.equal(tally(s, s.categories.c, m, 0).outcome, 'tie');
  s = run(s, 'battle.live', { categoryId: 'c', live: { attempt: 1 } });
  assert.throws(() => vote(s, 'j1', 'p1', 0));
  s = vote(s, 'j1', 'p4', 1); s = vote(s, 'j2', 'p4', 1); s = vote(s, 'j3', 'p1', 1);
  assert.equal(tally(s, s.categories.c, m, 1).outcome, 'b');
});

test('assigned audition: each dancer scored only by their judge', () => {
  let s = setup(4);
  s = run(s, 'entity.patch', { coll: 'categories', id: 'c', patch: { auditionMode: 'assigned' } });
  s = run(s, 'entity.patch', { coll: 'participants', id: 'p1', patch: { auditionJudgeId: 'j1' } });
  s = run(s, 'entity.patch', { coll: 'participants', id: 'p2', patch: { auditionJudgeId: 'j2' } });
  const sc = (j, p, v) => run(s, 'score.set', { categoryId: 'c', judgeId: j, participantId: p, criterionId: 'k', value: v }, judge(j));
  s = sc('j1', 'p1', 8);
  assert.throws(() => sc('j1', 'p2', 8));
  s = sc('j2', 'p2', 9);
  const r = showcaseRanking(s, 'c');
  assert.deepEqual(r.slice(0, 2).map((x) => [x.participant.id, x.total, x.group]), [['p2', 9, 'j2'], ['p1', 8, 'j1']]);
});

test('audition running order: one by one for the panel, one dancer per judge when assigned', () => {
  const people = [['p1', 'j1'], ['p2', 'j2'], ['p3', 'j3'], ['p4', 'j1'], ['p5', null], ['p6', 'j3'], ['p7', 'gone']];
  let s = { ...emptyState(), categories: { c: { id: 'c', type: 'battle', judgeIds: ['j1', 'j2', 'j3'], order: people.map(([id]) => id) } } };
  for (const [id, j] of people) s.participants[id] = { id, categoryId: 'c', name: id, auditionJudgeId: j };
  const ids = () => stageGroups(s, s.categories.c).map((g) => g.map((p) => p.id));
  assert.deepEqual(ids(), people.map(([id]) => [id]));
  s = { ...s, categories: { c: { ...s.categories.c, auditionMode: 'assigned' } } };
  assert.deepEqual(ids(), [['p1', 'p2', 'p3'], ['p4', 'p6'], ['p5'], ['p7']]); // no valid judge: last, alone
  s = apply(s, { type: 'stage.set', payload: { categoryId: 'c', currentId: 'p1', nextId: 'p4', currentIds: ['p1', 'p2', 'p3'], nextIds: ['p4', 'p6'] } });
  assert.deepEqual(stageIds(s.categories.c), ['p1', 'p2', 'p3']);
  const lanes = () => stageLanes(s, s.categories.c).map((l) => [l.judgeId, l.now?.id ?? null, l.next.map((p) => p.id)]);
  assert.deepEqual(lanes(), [['j1', 'p1', ['p4']], ['j2', 'p2', []], ['j3', 'p3', ['p6']]]);
  // the public page gets the same lanes, without saying which judge
  const pub = publicState({ ...s, events: { e: { id: 'e' } }, categories: { c: { ...s.categories.c, eventId: 'e', public: 'lineup' } } });
  assert.deepEqual(pub.lanes.c, [{ now: 'p1', next: ['p4'] }, { now: 'p2', next: [] }, { now: 'p3', next: ['p6'] }]);
  assert.ok(!/j[123]/.test(JSON.stringify(pub)));
  // p3 moves to judge 2 while on stage, which puts them in a later round: never on stage and up next at once
  s = run(s, 'entity.patch', { coll: 'participants', id: 'p3', patch: { auditionJudgeId: 'j2' } });
  const l = stageLanes(s, s.categories.c);
  assert.ok(stageGroups(s, s.categories.c).slice(1).flat().some((p) => p.id === 'p3'));
  assert.ok(!l.flatMap((x) => x.next).some((p) => ['p1', 'p2', 'p3'].includes(p.id)));
  assert.ok(l.some((x) => x.next.length));
  s = apply(s, { type: 'stage.set', payload: { categoryId: 'c', currentId: 'p4', nextId: null } }); // saved by an older version
  assert.deepEqual(stageIds(s.categories.c), ['p4']);
  assert.deepEqual(stageIds({ stage: { currentId: 'p2' } }), ['p2']);
  assert.deepEqual(stageIds({}), []);
});
