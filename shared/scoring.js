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
        const mean = others.reduce((a, b) => a + b, 0) / others.length;
        if (Math.abs(sh.total - mean) > outlierShare * max) outlier = true;
      }
      if (status !== 'done') missing++;
      if (outlier) outliers++;
      cells[`${j}|${p.id}`] = { ...sh, status, outlier };
    }
  }
  return { cells, missing, outliers, total };
}
