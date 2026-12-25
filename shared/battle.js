// Battle rules: bracket building, voting tallies, extension rounds.
// A category of type 'battle' has:
//   bracket: { id, size, pairing: 'standard'|'listed', seeds: [participantId...] }  (seeds in seed order)
//   results: { matchId: { winner, method: 'votes'|'admin', ts } }
//   live:    { matchId, attempt (0 = main, 1 = extension), open, revealed }
// Votes live in state.votes[`${categoryId}|${matchId}|${attempt}|${judgeId}`] = participantId | 'tie'.

export const voteKey = (c, m, a, j) => `${c}|${m}|${a}|${j}`;
export const MAX_EXTENSIONS = 1;

// Standard seeding so the top seeds meet as late as possible: 8 -> [1,8,4,5,2,7,3,6]
export function standardOrder(n) {
  let order = [1, 2];
  while (order.length < n) {
    const len = order.length * 2;
    order = order.flatMap((s) => [s, len + 1 - s]);
  }
  return order.slice(0, n);
}

export const isPowerOfTwo = (n) => n >= 2 && (n & (n - 1)) === 0;

export function roundName(players) {
  if (players === 2) return 'Final';
  if (players === 4) return 'Semi-final';
  return `Top ${players}`;
}

export function bracketSlots(bracket) {
  if (!bracket) return [];
  const seeds = bracket.seeds || [];
  if (bracket.pairing === 'listed') return seeds;
  return standardOrder(seeds.length).map((s) => seeds[s - 1]);
}

// Full bracket with winners propagated. A stored winner only counts if it is actually in that match,
// so changing an earlier result automatically clears anything that depended on it.
export function deriveBracket(cat) {
  const b = cat?.bracket;
  if (!b?.seeds?.length || !isPowerOfTwo(b.seeds.length)) return { rounds: [], champion: null, matches: {} };
  const results = cat.results || {};
  const rounds = [];
  const matches = {};
  let players = bracketSlots(b);
  let r = 0;
  while (players.length >= 2) {
    const list = [];
    for (let i = 0; i < players.length; i += 2) {
      const id = `${b.id}:r${r}m${i / 2}`;
      const a = players[i] ?? null;
      const bb = players[i + 1] ?? null;
      const stored = results[id]?.winner;
      const winner = stored && (stored === a || stored === bb) && a && bb ? stored : null;
      const m = { id, round: r, index: i / 2, a, b: bb, winner, method: winner ? results[id].method : null };
      list.push(m);
      matches[id] = m;
    }
    rounds.push({ index: r, name: roundName(players.length), matches: list });
    players = list.map((m) => m.winner);
    r++;
  }
  const final = rounds[rounds.length - 1]?.matches[0];
  return { rounds, champion: final?.winner || null, matches };
}

// Next match that is ready (both dancers known) but has no winner, in bracket order.
export function nextMatch(br) {
  for (const r of br.rounds) for (const m of r.matches) if (!m.winner && m.a && m.b) return m;
  return null;
}

// Votes for one attempt. outcome: 'a' | 'b' | 'tie' | null (still waiting for votes).
export function tally(state, cat, match, attempt) {
  const judges = cat.judgeIds || [];
  const votes = {};
  let a = 0, b = 0, tie = 0;
  for (const j of judges) {
    const v = state.votes?.[voteKey(cat.id, match.id, attempt, j)];
    if (v === undefined) continue;
    votes[j] = v;
    if (v === match.a) a++;
    else if (v === match.b) b++;
    else tie++;
  }
  const cast = a + b + tie;
  const allIn = judges.length > 0 && cast === judges.length;
  let outcome = null;
  if (allIn) outcome = a > b ? 'a' : b > a ? 'b' : 'tie';
  return { votes, a, b, tie, cast, total: judges.length, allIn, outcome };
}

export function canVote(cat, matchId, attempt) {
  const live = cat.live;
  return !!live && live.matchId === matchId && live.attempt === attempt && live.open && !cat.locked;
}

// ---------------- 7 to Smoke ----------------
// cat.smoke = { id, queue: [participantIds at start], results: [steps in order], timer, finished }
// A step is a result { winner, method } or a change to the queue by the admin:
//   { queue: 'skip' | 'out' | 'back' | 'challenge', id }
// cat.pointsToWin (default 7), cat.timeLimitMin (null = no limit)
// The front two dancers battle. Winner stays at the front and gets a point; loser goes to the back.
function moveInQueue(queue, { queue: action, id }) {
  const others = queue.filter((x) => x !== id);
  if (action === 'out') return others;
  if (action === 'challenge') return [others[0], id, ...others.slice(1)]; // whoever was next waits one more battle
  return [...others, id]; // skip, back
}

export function deriveSmoke(cat) {
  const sm = cat?.smoke;
  const target = Number(cat?.pointsToWin) || 7;
  const empty = { started: false, queue: [], out: [], points: {}, history: [], current: null, matches: {}, champion: null, target, standings: [] };
  if (!sm?.queue?.length || sm.queue.length < 2) return empty;
  let queue = [...sm.queue];
  const out = [];
  const points = Object.fromEntries(queue.map((id) => [id, 0]));
  const history = [];
  const matches = {};
  let champion = null;
  let turn = 0; // goes up whenever two other dancers face each other, so votes never carry over
  for (const r of sm.results || []) {
    if (r.queue) {
      const [a, b] = queue;
      queue = moveInQueue(queue, r);
      if (r.queue === 'out') out.push(r.id);
      if (r.queue === 'back') out.splice(out.indexOf(r.id), 1);
      if (queue[0] !== a || queue[1] !== b) turn++;
      continue;
    }
    const [a, b, ...rest] = queue;
    const m = { id: `${sm.id}:s${turn}`, index: history.length, a, b, winner: r.winner, method: r.method };
    turn++;
    history.push(m);
    matches[m.id] = m;
    const loser = r.winner === a ? b : a;
    points[r.winner] = (points[r.winner] || 0) + 1;
    queue = [r.winner, ...rest, loser];
    if (points[r.winner] >= target) { champion = r.winner; break; }
  }
  if (!champion && sm.finished?.winner) champion = sm.finished.winner;
  let current = null;
  if (!champion) {
    // holds: the front dancer won the last battle (not so at the start, or after a skip)
    current = { id: `${sm.id}:s${turn}`, nextId: `${sm.id}:s${turn + 1}`, index: history.length, a: queue[0], b: queue[1], winner: null, holds: history[history.length - 1]?.winner === queue[0] };
    matches[current.id] = current;
  }
  const place = (id) => (queue.includes(id) ? queue.indexOf(id) : queue.length);
  const standings = Object.entries(points).map(([id, p]) => ({ id, points: p, out: out.includes(id) })).sort((x, y) => y.points - x.points || place(x.id) - place(y.id));
  return { started: true, queue, out, points, history, current, matches, champion, target, standings, finished: sm.finished || null };
}

// Why the admin can't make this change to the queue now, or null when it's fine.
export function queueRefusal(sm, action, id) {
  if (!sm.current) return '7 to Smoke is not running';
  if (action === 'back') return sm.out.includes(id) ? null : 'This dancer is not out';
  const at = sm.queue.indexOf(id);
  if (at === -1) return 'This dancer is not in the queue';
  if (action === 'challenge') return at === 0 ? 'This dancer is already staying on' : at === 1 ? 'This dancer is already the challenger' : null;
  if (action !== 'skip' && action !== 'out') return 'Unknown change';
  if (sm.queue.length <= 2) return 'Only two dancers are left. Give the win to the other dancer instead';
  return action === 'skip' && at === sm.queue.length - 1 ? 'This dancer is already last' : null;
}

// Timer: { durationMs, elapsedMs, startedAt|null }. `now` should be hub time (see sync clock offset).
export function timerRemaining(timer, now) {
  if (!timer?.durationMs) return null;
  const elapsed = (timer.elapsedMs || 0) + (timer.startedAt ? Math.max(0, now - timer.startedAt) : 0);
  return Math.max(0, timer.durationMs - elapsed);
}

// All matches a vote can refer to, for either battle format.
export function matchesOf(cat) {
  return cat?.type === 'smoke' ? deriveSmoke(cat).matches : deriveBracket(cat).matches;
}
