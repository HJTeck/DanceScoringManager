import { scoreKey, submitKey } from './model.js';

export const round2 = (n) => Math.round(n * 100) / 100;

export function participantsOf(s, categoryId) {
  const cat = s.categories[categoryId];
  const list = Object.values(s.participants).filter((p) => p.categoryId === categoryId);
  const order = cat?.order || [];
  const pos = (p) => {
    const i = order.indexOf(p.id);
    return i === -1 ? 1e6 + (Number(p.number) || 0) : i;
  };
  return list.sort((a, b) => pos(a) - pos(b));
}

export function judgesOf(s, categoryId) {
  const cat = s.categories[categoryId];
  return (cat?.judgeIds || []).map((id) => s.judges[id]).filter(Boolean);
}

// One judge's sheet for one participant.
export function judgeSheet(s, cat, judgeId, participantId) {
  const values = {};
  let total = 0;
  let filled = 0;
  for (const c of cat.criteria || []) {
    const v = s.scores[scoreKey(cat.id, judgeId, participantId, c.id)];
    values[c.id] = v;
    if (typeof v === 'number') {
      total += v;
      filled++;
    }
  }
  const n = (cat.criteria || []).length;
  return {
    values,
    total: round2(total),
    filled,
    complete: n > 0 && filled === n,
    started: filled > 0,
    submitted: !!s.submits[submitKey(cat.id, judgeId, participantId)],
  };
}

export const isAssignedAudition = (cat) => cat?.type === 'battle' && cat.auditionMode === 'assigned';

// Which judges score this participant: everyone on the panel, or only the assigned judge.
export function judgesForParticipant(cat, p) {
  if (isAssignedAudition(cat)) return p.auditionJudgeId && cat.judgeIds?.includes(p.auditionJudgeId) ? [p.auditionJudgeId] : [];
  return cat.judgeIds || [];
}

// Who dances together, in running order. Whole panel: one dancer at a time. Assigned judges: every judge's
// first dancer dance together, then every judge's second, and so on. Dancers without a judge come last, alone.
export function stageGroups(s, cat) {
  const parts = participantsOf(s, cat.id);
  if (!isAssignedAudition(cat)) return parts.map((p) => [p]);
  const queues = (cat.judgeIds || []).map((j) => parts.filter((p) => judgesForParticipant(cat, p)[0] === j));
  const rounds = Array.from({ length: Math.max(0, ...queues.map((q) => q.length)) }, (_, i) => queues.map((q) => q[i]).filter(Boolean));
  return [...rounds, ...parts.filter((p) => !judgesForParticipant(cat, p).length).map((p) => [p])];
}

// Everyone on stage now (usually one dancer; several when each judge scores their own dancer).
export const stageIds = (cat) => cat?.stage?.currentIds ?? [cat?.stage?.currentId].filter(Boolean);

// The stage as lanes: who dances now and who gets ready next. One lane, or one per judge when each judge
// scores their own dancer. A dancer without a judge gets a lane only while on stage.
export function stageLanes(s, cat, ahead = 5) {
  const groups = stageGroups(s, cat);
  const now = stageIds(cat).map((id) => s.participants[id]).filter(Boolean);
  const later = groups.slice(groups.findIndex((g) => g.some((p) => now.includes(p))) + 1).flat()
    .filter((p) => !now.includes(p)); // changing judges mid-round can put someone on stage into a later round
  if (!isAssignedAudition(cat)) return [{ judgeId: null, now: now[0] || null, next: later.slice(0, ahead) }];
  const judgeOf = (p) => judgesForParticipant(cat, p)[0] ?? null;
  return [...(cat.judgeIds || []), null]
    .map((j) => ({ judgeId: j, now: now.find((p) => judgeOf(p) === j) || null, next: j ? later.filter((p) => judgeOf(p) === j).slice(0, ahead) : [] }))
    .filter((l) => l.now || l.next.length);
}

export const maxTotalPerJudge = (cat) => (cat.criteria || []).reduce((a, c) => a + Number(c.max || 0), 0);

// Showcase ranking. opts.onlyJudgeId -> ranking based on that judge's scores only (judge view).
export function showcaseRanking(s, categoryId, opts = {}) {
  const cat = s.categories[categoryId];
  if (!cat) return [];
  const tiebreak = cat.tiebreak || {};
  const rows = participantsOf(s, categoryId).map((p) => {
    const judges = opts.onlyJudgeId ? [opts.onlyJudgeId] : judgesForParticipant(cat, p);
    const perJudge = {};
    let total = 0;
    let complete = judges.length > 0;
    for (const j of judges) {
      const sh = judgeSheet(s, cat, j, p.id);
      perJudge[j] = sh;
      total += sh.total;
      if (!sh.complete) complete = false;
    }
    return { participant: p, perJudge, total: round2(total), complete, group: isAssignedAudition(cat) ? p.auditionJudgeId || null : null };
  });

  rows.sort((a, b) => b.total - a.total || (tiebreak[a.participant.id] ?? 999) - (tiebreak[b.participant.id] ?? 999));

  // Ranks: equal totals with no admin tiebreak share a rank and are flagged as TIE.
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    const sameAsPrev =
      prev && prev.total === r.total && (tiebreak[prev.participant.id] ?? null) === (tiebreak[r.participant.id] ?? null);
    r.rank = sameAsPrev ? prev.rank : i + 1;
  });
  rows.forEach((r) => {
    r.tie = rows.filter((x) => x.rank === r.rank).length > 1;
  });
  return rows;
}

const median = (list) => {
  const a = [...list].sort((x, y) => x - y);
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};

// Suggest n qualifiers from the audition. Whole panel: the top n. Assigned judges: best of each
// judge's group, taking turns. When a tie (or an uneven split between judges) decides the last
// places, nobody is dropped silently: those dancers come back as `contenders` for the admin.
export function pickQualifiers(rows, cat, n) {
  const groups = isAssignedAudition(cat) ? (cat.judgeIds || []).map((j) => rows.filter((r) => r.group === j)) : [rows];
  const same = (g, r) => g.filter((x) => x.rank === r.rank);
  let picked = [];
  const taken = groups.map(() => 0);
  const contenders = new Set();
  for (let i = 0; picked.length < n; i++) {
    const round = groups.map((g, k) => [g, k]).filter(([g]) => g[i]);
    if (!round.length) break;
    if (picked.length + round.length > n) {
      for (const [g] of round) for (const r of same(g, g[i])) contenders.add(r);
      break;
    }
    for (const [g, k] of round) { picked.push(g[i]); taken[k] = i + 1; }
  }
  groups.forEach((g, k) => {
    const last = g[taken[k] - 1];
    const after = g[taken[k]];
    if (last && after && last.rank === after.rank) for (const r of same(g, last)) contenders.add(r);
  });
  picked = picked.filter((r) => !contenders.has(r));
  return { picked: picked.map((r) => r.participant.id), contenders: rows.filter((r) => contenders.has(r)).map((r) => r.participant.id), spots: contenders.size ? n - picked.length : 0 };
}

// Judge's phone: may the score sheet jump to the dancer who just came on stage?
// Never while the judge is typing, has unsent scores, or chose this dancer on purpose.
export function mayFollowStage({ sheet, typing = false, chosen = false }) {
  if (typing) return false;
  if (sheet.submitted) return true;
  return !sheet.started && !chosen;
}

// Admin checks: missing scores and outliers (a judge far from the rest of the panel
// often means scores were typed into the wrong participant).
export function scoringChecks(s, categoryId, outlierShare = 0.2) {
  const cat = s.categories[categoryId];
  if (!cat) return { cells: {}, missing: 0, outliers: 0, total: 0 };
  const judges = cat.judgeIds || [];
  const max = maxTotalPerJudge(cat);
  const cells = {};
  let missing = 0;
  let outliers = 0;
  let total = 0;
  for (const p of participantsOf(s, categoryId)) {
    const mine = judgesForParticipant(cat, p);
    const sheets = judges.filter((j) => mine.includes(j)).map((j) => [j, judgeSheet(s, cat, j, p.id)]);
    for (const j of judges) if (!mine.includes(j)) cells[`${j}|${p.id}`] = { status: 'na', total: 0, values: {}, started: false };
    for (const [j, sh] of sheets) {
      total++;
      let status = sh.complete ? (sh.submitted ? 'done' : 'unsent') : sh.started ? 'partial' : 'empty';
      let outlier = false;
      const others = sheets.filter(([jj, o]) => jj !== j && o.complete).map(([, o]) => o.total);
      if (sh.complete && others.length >= 1 && max > 0) {
        // Compare with the panel's middle score, so one odd judge doesn't make the others look odd too.
        // With only two judges there is no middle: compare them with each other (both get flagged).
        const reference = others.length === 1 ? others[0] : median([...others, sh.total]);
        if (Math.abs(sh.total - reference) > outlierShare * max) outlier = true;
      }
      if (status !== 'done') missing++;
      if (outlier) outliers++;
      cells[`${j}|${p.id}`] = { ...sh, status, outlier };
    }
  }
  return { cells, missing, outliers, total };
}
