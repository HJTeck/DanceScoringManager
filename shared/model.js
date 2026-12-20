// Shared data model: used by the hub (authoritative) and by every device (optimistic local copy).
// State is changed ONLY by applying operations ("ops"). Each op = { id, type, payload, actor, ts, seq }.

import { deriveBracket, deriveSmoke, matchesOf, canVote, voteKey } from './battle.js';

export const COLLECTIONS = ['events', 'judges', 'categories', 'participants'];

export function emptyState() {
  return { events: {}, judges: {}, categories: {}, participants: {}, scores: {}, submits: {}, votes: {} };
}

// Random id that works on plain http (crypto.randomUUID needs https).
export function newId(prefix = '') {
  const b = new Uint8Array(9);
  globalThis.crypto.getRandomValues(b);
  return prefix + Array.from(b, (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 14);
}

export const scoreKey = (c, j, p, k) => `${c}|${j}|${p}|${k}`;
export const submitKey = (c, j, p) => `${c}|${j}|${p}`;

// ---------- helpers (immutable updates, so React sees new references) ----------
const put = (s, coll, id, val) => ({ ...s, [coll]: { ...s[coll], [id]: val } });
const drop = (s, coll, ids) => {
  const set = new Set(ids);
  if (!set.size) return s;
  const next = {};
  for (const [k, v] of Object.entries(s[coll])) if (!set.has(k)) next[k] = v;
  return { ...s, [coll]: next };
};
const dropKeysWhere = (s, coll, pred) => drop(s, coll, Object.keys(s[coll]).filter(pred));

function cascadeDelete(s, coll, id) {
  if (coll === 'events') {
    for (const c of Object.values(s.categories)) if (c.eventId === id) s = cascadeDelete(s, 'categories', c.id);
    for (const j of Object.values(s.judges)) if (j.eventId === id) s = cascadeDelete(s, 'judges', j.id);
    return drop(s, 'events', [id]);
  }
  if (coll === 'categories') {
    s = drop(s, 'participants', Object.values(s.participants).filter((p) => p.categoryId === id).map((p) => p.id));
    s = dropKeysWhere(s, 'scores', (k) => k.startsWith(id + '|'));
    s = dropKeysWhere(s, 'submits', (k) => k.startsWith(id + '|'));
    s = dropKeysWhere(s, 'votes', (k) => k.startsWith(id + '|'));
    return drop(s, 'categories', [id]);
  }
  if (coll === 'participants') {
    s = dropKeysWhere(s, 'scores', (k) => k.split('|')[2] === id);
    s = dropKeysWhere(s, 'submits', (k) => k.split('|')[2] === id);
    return drop(s, 'participants', [id]);
  }
  if (coll === 'judges') {
    s = dropKeysWhere(s, 'scores', (k) => k.split('|')[1] === id);
    s = dropKeysWhere(s, 'submits', (k) => k.split('|')[1] === id);
    s = dropKeysWhere(s, 'votes', (k) => k.split('|')[3] === id);
    for (const c of Object.values(s.categories)) {
      if (c.judgeIds?.includes(id)) s = put(s, 'categories', c.id, { ...c, judgeIds: c.judgeIds.filter((x) => x !== id) });
    }
    return drop(s, 'judges', [id]);
  }
  return drop(s, coll, [id]);
}

// ---------- validation ----------
// actor = { role: 'admin'|'monitor'|'judge'|'mc'|'display', judgeId? }
export function validate(s, op, actor) {
  const { type, payload: p = {} } = op;
  const isAdmin = actor?.role === 'admin';

  if (type === 'entity.put' || type === 'entity.patch' || type === 'entity.delete') {
    if (!isAdmin) return 'Only the admin can change setup';
    if (!COLLECTIONS.includes(p.coll)) return 'Unknown collection';
    if (!p.id) return 'Missing id';
    if (type === 'entity.patch' && !s[p.coll][p.id]) return 'Item no longer exists';
    return null;
  }

  if (type === 'score.set' || type === 'score.submit') {
    const cat = s.categories[p.categoryId];
    if (!cat) return 'Category not found';
    if (!s.participants[p.participantId] || s.participants[p.participantId].categoryId !== cat.id) return 'Participant not in this category';
    if (!isAdmin) {
      if (actor?.role !== 'judge' || actor.judgeId !== p.judgeId) return 'You can only enter your own scores';
      if (!cat.judgeIds?.includes(p.judgeId)) return 'You are not judging this category';
      if (cat.locked) return 'Scoring is locked for this category';
      if (cat.type === 'battle' && cat.auditionMode === 'assigned' && s.participants[p.participantId].auditionJudgeId !== p.judgeId) {
        return 'This dancer is assigned to another judge';
      }
    }
    if (type === 'score.set') {
      const crit = cat.criteria?.find((c) => c.id === p.criterionId);
      if (!crit) return 'Criterion not found';
      if (p.value !== null) {
        const v = Number(p.value);
        const step = cat.step || 0.25;
        if (!Number.isFinite(v) || v < 0 || v > crit.max) return `Score must be between 0 and ${crit.max}`;
        if (Math.abs(v / step - Math.round(v / step)) > 1e-9) return `Score must be in steps of ${step}`;
      }
    }
    return null;
  }

  if (type === 'battle.vote') {
    const cat = s.categories[p.categoryId];
    if (!cat) return 'Category not found';
    if (!isAdmin) {
      if (actor?.role !== 'judge' || actor.judgeId !== p.judgeId) return 'You can only vote for yourself';
      if (!cat.judgeIds?.includes(p.judgeId)) return 'You are not judging this category';
      if (!canVote(cat, p.matchId, p.attempt)) return 'Voting is closed for this battle';
    }
    const m = matchesOf(cat)[p.matchId];
    if (!m) return 'Battle not found';
    if (p.choice !== null && p.choice !== 'tie' && p.choice !== m.a && p.choice !== m.b) return 'Invalid vote';
    return null;
  }

  if (type === 'battle.result' || type === 'battle.live') {
    if (!isAdmin) return 'Only the admin can run battles';
    const cat = s.categories[p.categoryId];
    if (!cat) return 'Category not found';
    if (type === 'battle.result') {
      const m = deriveBracket(cat).matches[p.matchId];
      if (!m) return 'Battle not found';
      if (p.winner && p.winner !== m.a && p.winner !== m.b) return 'Winner must be one of the two dancers';
    }
    return null;
  }

  if (type === 'smoke.result' || type === 'smoke.undo' || type === 'smoke.set') {
    if (!isAdmin) return 'Only the admin can run 7 to Smoke';
    const cat = s.categories[p.categoryId];
    if (!cat || cat.type !== 'smoke') return 'Category not found';
    if (type === 'smoke.set') return null;
    const sm = deriveSmoke(cat);
    if (!sm.started) return '7 to Smoke has not started';
    if (type === 'smoke.undo') return cat.smoke.results?.length || cat.smoke.finished ? null : 'Nothing to undo';
    if (!sm.current || sm.current.id !== p.matchId) return 'That battle is already decided';
    if (p.winner !== sm.current.a && p.winner !== sm.current.b) return 'Winner must be one of the two dancers';
    return null;
  }

  if (type === 'stage.set') {
    if (!isAdmin && actor?.role !== 'mc') return 'Only admin or MC can move the running order';
    if (!s.categories[p.categoryId]) return 'Category not found';
    return null;
  }

  if (type === 'display.set') {
    if (!isAdmin) return 'Only the admin controls the display';
    if (!s.events[p.eventId]) return 'Event not found';
    return null;
  }

  return 'Unknown operation';
}

// ---------- apply ----------
export function apply(s, op) {
  const { type, payload: p = {} } = op;
  switch (type) {
    case 'entity.put':
      return put(s, p.coll, p.id, { ...p.value, id: p.id });
    case 'entity.patch': {
      const cur = s[p.coll][p.id];
      return cur ? put(s, p.coll, p.id, { ...cur, ...p.patch, id: p.id }) : s;
    }
    case 'entity.delete':
      return cascadeDelete(s, p.coll, p.id);
    case 'score.set': {
      const k = scoreKey(p.categoryId, p.judgeId, p.participantId, p.criterionId);
      if (p.value === null || p.value === undefined || p.value === '') return drop(s, 'scores', [k]);
      return put(s, 'scores', k, Number(p.value));
    }
    case 'score.submit': {
      const k = submitKey(p.categoryId, p.judgeId, p.participantId);
      return p.submitted ? put(s, 'submits', k, op.ts || Date.now()) : drop(s, 'submits', [k]);
    }
    case 'battle.vote': {
      const k = voteKey(p.categoryId, p.matchId, p.attempt, p.judgeId);
      return p.choice === null || p.choice === undefined ? drop(s, 'votes', [k]) : put(s, 'votes', k, p.choice);
    }
    case 'battle.result': {
      const cat = s.categories[p.categoryId];
      const results = { ...(cat.results || {}) };
      if (p.winner) results[p.matchId] = { winner: p.winner, method: p.method || 'admin', ts: op.ts || Date.now() };
      else delete results[p.matchId];
      return put(s, 'categories', cat.id, { ...cat, results });
    }
    case 'battle.live': {
      const cat = s.categories[p.categoryId];
      return put(s, 'categories', cat.id, { ...cat, live: p.live === null ? null : { ...(cat.live || {}), ...p.live } });
    }
    case 'smoke.result': {
      const cat = s.categories[p.categoryId];
      const smoke = { ...cat.smoke, results: [...(cat.smoke.results || []), { winner: p.winner, method: p.method || 'admin' }] };
      return put(s, 'categories', cat.id, { ...cat, smoke });
    }
    case 'smoke.undo': {
      const cat = s.categories[p.categoryId];
      const smoke = cat.smoke.finished ? { ...cat.smoke, finished: null } : { ...cat.smoke, results: cat.smoke.results.slice(0, -1) };
      return put(s, 'categories', cat.id, { ...cat, smoke, live: null }); // voting restarts for the re-opened battle
    }
    case 'smoke.set': {
      // Start/restart (p.start), timer actions (p.timer = 'start'|'pause'|'reset'), or finish (p.finished).
      const cat = s.categories[p.categoryId];
      const now = op.ts || Date.now();
      let smoke = { ...(cat.smoke || {}) };
      if (p.start) {
        const mins = Number(cat.timeLimitMin) || 0;
        smoke = { id: p.start.id, queue: p.start.queue, results: [], finished: null, timer: mins ? { durationMs: mins * 60000, elapsedMs: 0, startedAt: null } : null };
      }
      if (p.timer && smoke.timer) {
        const t = { ...smoke.timer };
        if (p.timer === 'start' && !t.startedAt) t.startedAt = now;
        if (p.timer === 'pause' && t.startedAt) { t.elapsedMs = (t.elapsedMs || 0) + (now - t.startedAt); t.startedAt = null; }
        if (p.timer === 'reset') { t.elapsedMs = 0; t.startedAt = null; }
        smoke.timer = t;
      }
      if ('finished' in p) smoke.finished = p.finished;
      return put(s, 'categories', cat.id, { ...cat, smoke });
    }
    case 'stage.set': {
      const cat = s.categories[p.categoryId];
      return put(s, 'categories', cat.id, { ...cat, stage: { currentId: p.currentId ?? null, nextId: p.nextId ?? null } });
    }
    case 'display.set': {
      const ev = s.events[p.eventId];
      return put(s, 'events', ev.id, { ...ev, display: { ...(ev.display || {}), ...p.patch, updatedAt: op.ts || Date.now() } });
    }
    default:
      return s;
  }
}

// ---------- privacy filters (judges must not see other judges' scores) ----------
// Public results page: only categories the admin published. 'lineup' = dancers, running order,
// battle pairings and winners; 'results' adds scores (totals, rankings). Judges' votes never leave.
export const PUBLIC_LEVELS = ['off', 'lineup', 'results'];
export function publicState(s) {
  const out = emptyState();
  for (const c of Object.values(s.categories)) {
    if (c.public !== 'lineup' && c.public !== 'results') continue;
    const ev = s.events[c.eventId];
    if (!ev) continue;
    out.categories[c.id] = { ...c, tiebreak: c.public === 'results' ? c.tiebreak : undefined };
    out.events[ev.id] ||= { id: ev.id, name: ev.name, date: ev.date, createdAt: ev.createdAt };
    for (const p of Object.values(s.participants)) if (p.categoryId === c.id) out.participants[p.id] = p;
    for (const id of c.judgeIds || []) if (s.judges[id]) out.judges[id] = { id, name: s.judges[id].name, eventId: s.judges[id].eventId };
    if (c.public === 'results') {
      for (const [k, v] of Object.entries(s.scores)) if (k.startsWith(c.id + '|')) out.scores[k] = v;
    }
  }
  return out;
}

export function filterStateFor(s, actor) {
  if (actor?.role === 'public') return publicState(s);
  if (actor?.role !== 'judge') return s;
  const mine = (k) => k.split('|')[1] === actor.judgeId;
  const scores = {};
  for (const [k, v] of Object.entries(s.scores)) if (mine(k)) scores[k] = v;
  const submits = {};
  for (const [k, v] of Object.entries(s.submits)) if (mine(k)) submits[k] = v;
  const votes = {};
  for (const [k, v] of Object.entries(s.votes || {})) if (k.split('|')[3] === actor.judgeId) votes[k] = v;
  return { ...s, scores, submits, votes };
}

export function opVisibleTo(op, actor) {
  if (actor?.role === 'public') return false; // public pages get fresh snapshots instead of ops
  if (actor?.role !== 'judge') return true;
  if (op.type === 'score.set' || op.type === 'score.submit' || op.type === 'battle.vote') return op.payload.judgeId === actor.judgeId;
  return true;
}
