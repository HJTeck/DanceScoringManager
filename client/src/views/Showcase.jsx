// Showcase views shared by Admin (editable) and Monitor (read-only).
import React, { useState } from 'react';
import { countryName } from '../../../shared/countries.js';
import { participantsOf, judgesOf, judgeSheet, maxTotalPerJudge, scoringChecks, showcaseRanking, stageIds, stageLanes } from '../../../shared/scoring.js';
import { Who, fmt, Empty, downloadFile, csv } from '../ui.jsx';

export function ScoringGrid({ state, catId, canEdit, dispatch }) {
  const [editing, setEditing] = useState(null);
  const cat = state.categories[catId];
  const parts = participantsOf(state, catId);
  const judges = judgesOf(state, catId);
  if (!judges.length || !parts.length || !cat.criteria?.length) {
    return <Empty>Add criteria, judges and participants to this category in Setup first.</Empty>;
  }
  const chk = scoringChecks(state, catId);
  const max = maxTotalPerJudge(cat);
  const done = chk.total - chk.missing;
  const onStage = stageIds(cat).map((id) => state.participants[id]).filter(Boolean);
  const upNext = onStage.length ? stageLanes(state, cat, 1).flatMap((l) => l.next) : [];
  const list = (people) => people.map((p) => `#${p.number} ${p.name}`).join(', ');

  function toggleLock() {
    if (!cat.locked && chk.missing > 0) {
      const list = parts.flatMap((p) => judges.filter((j) => !['done', 'na'].includes(chk.cells[`${j.id}|${p.id}`].status)).map((j) => `${j.name} → #${p.number} ${p.name}`));
      const more = list.length > 8 ? `\n…and ${list.length - 8} more` : '';
      if (!confirm(`${list.length} score sheet${list.length > 1 ? 's are' : ' is'} missing or not submitted:\n\n${list.slice(0, 8).join('\n')}${more}\n\nJudges can't score after locking. Lock anyway?`)) return;
    }
    dispatch('entity.patch', { coll: 'categories', id: catId, patch: { locked: !cat.locked } });
  }

  return (
    <div className="stack">
      <div className="row wrap gap">
        <div className="stat"><b>{done}</b>/{chk.total} score sheets submitted</div>
        {chk.outliers > 0 && <div className="stat warn">⚠ {chk.outliers} sheet{chk.outliers > 1 ? 's' : ''} far from the rest of the panel — check for wrong participant</div>}
        <div className="spacer" />
        {onStage.length > 0 && <div className="stat">On stage: <b>{list(onStage)}</b></div>}
        {upNext.length > 0 && <div className="stat">Up next: <b>{list(upNext)}</b></div>}
        {canEdit ? (
          <button className={`btn ${cat.locked ? 'danger' : ''}`} onClick={toggleLock}>
            {cat.locked ? '🔒 Locked — tap to unlock' : '🔓 Open — tap to lock'}
          </button>
        ) : (
          <div className="stat">{cat.locked ? '🔒 Locked' : '🔓 Judges can edit'}</div>
        )}
      </div>

      <div className="legend small">
        <span className="cell-done">Submitted</span><span className="cell-unsent">Filled, not submitted</span>
        <span className="cell-partial">Partly filled</span><span className="cell-empty">Empty</span>
        <span className="cell-outlier">⚠ Outlier</span>
        {canEdit && <span className="muted">Tap a cell to amend.</span>}
      </div>

      <div className="table-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th className="left">Participant</th>
              {judges.map((j) => <th key={j.id}>{j.name}</th>)}
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {parts.map((p) => {
              let total = 0;
              return (
                <tr key={p.id} className={onStage.includes(p) ? 'on-stage' : ''}>
                  <td className="left"><Who p={p} size={32} /></td>
                  {judges.map((j) => {
                    const c = chk.cells[`${j.id}|${p.id}`];
                    total += c.total;
                    return (
                      c.status === 'na' ? <td key={j.id} className="cell cell-na">·</td> :
                      <td key={j.id} className={`cell cell-${c.status} ${c.outlier ? 'cell-outlier' : ''} ${canEdit ? 'clickable' : ''}`}
                        onClick={() => canEdit && setEditing({ judgeId: j.id, participantId: p.id })}
                        title={(cat.criteria || []).map((k) => `${k.name}: ${fmt(c.values[k.id])}`).join('\n')}>
                        {c.started ? fmt(c.total) : '–'}<span className="muted small">/{max}</span>
                        {c.outlier && ' ⚠'}
                      </td>
                    );
                  })}
                  <td className="cell total">{fmt(total)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && <EditSheet state={state} cat={cat} {...editing} dispatch={dispatch} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EditSheet({ state, cat, judgeId, participantId, dispatch, onClose }) {
  const sheet = judgeSheet(state, cat, judgeId, participantId);
  const [vals, setVals] = useState(() => Object.fromEntries((cat.criteria || []).map((k) => [k.id, sheet.values[k.id] ?? ''])));
  const [submitted, setSubmitted] = useState(sheet.submitted);
  const step = cat.step || 0.25;

  function save() {
    for (const k of cat.criteria) {
      const v = vals[k.id] === '' ? null : Number(vals[k.id]);
      const before = sheet.values[k.id] ?? null;
      if (v !== before && dispatch('score.set', { categoryId: cat.id, judgeId, participantId, criterionId: k.id, value: v })) return;
    }
    if (submitted !== sheet.submitted) dispatch('score.submit', { categoryId: cat.id, judgeId, participantId, submitted });
    onClose();
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Amend score</h3>
        <Who p={state.participants[participantId]} />
        <p className="muted">Judge: <b>{state.judges[judgeId]?.name}</b> · this change is recorded in History</p>
        <div className="stack">
          {cat.criteria.map((k) => (
            <label key={k.id} className="row between">
              <span>{k.name} <span className="muted small">(max {k.max})</span></span>
              <input className="score-input" type="number" step={step} min={0} max={k.max} inputMode="decimal"
                value={vals[k.id]} onChange={(e) => setVals({ ...vals, [k.id]: e.target.value })} />
            </label>
          ))}
          <label className="row gap"><input type="checkbox" checked={submitted} onChange={(e) => setSubmitted(e.target.checked)} /> Marked as submitted</label>
        </div>
        <div className="row gap end">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
}

export function Results({ state, catId, canEdit, dispatch }) {
  const cat = state.categories[catId];
  const judges = judgesOf(state, catId);
  const rows = showcaseRanking(state, catId);
  if (!rows.length) return <Empty>No participants yet.</Empty>;
  const incomplete = rows.filter((r) => !r.complete).length;
  const tiebreak = cat.tiebreak || {};

  const setTie = (pid, v) => {
    const next = { ...tiebreak };
    if (v === '') delete next[pid]; else next[pid] = Number(v);
    dispatch('entity.patch', { coll: 'categories', id: catId, patch: { tiebreak: next } });
  };

  const ev = state.events[cat.eventId];
  const baseName = `${ev?.name || 'event'} - ${cat.name}`.replace(/[\\/:*?"<>|]/g, '');

  function exportSummary() {
    const head = ['Rank', 'No.', 'Name', 'Crew / state', 'Country', ...judges.map((j) => j.name), 'Total', 'Note'];
    const body = rows.map((r) => [r.rank, r.participant.number, r.participant.name, r.participant.crew || '', countryName(r.participant),
      ...judges.map((j) => (r.perJudge[j.id] ? fmt(r.perJudge[j.id].total) : '')), fmt(r.total), [r.tie && 'TIE', !r.complete && 'incomplete'].filter(Boolean).join(' ')]);
    downloadFile(`${baseName} - ranking.csv`, csv([head, ...body]));
  }
  function exportDetail() {
    const head = ['Rank', 'No.', 'Name', 'Crew / state', 'Country', 'Judge', ...cat.criteria.map((k) => `${k.name} (/${k.max})`), 'Judge total'];
    const body = [];
    for (const r of rows) for (const j of judges) {
      const sh = r.perJudge[j.id];
      if (!sh) continue;
      body.push([r.rank, r.participant.number, r.participant.name, r.participant.crew || '', countryName(r.participant), j.name, ...cat.criteria.map((k) => fmt(sh.values[k.id])), fmt(sh.total)]);
    }
    downloadFile(`${baseName} - detailed scores.csv`, csv([head, ...body]));
  }

  return (
    <div className="stack printable">
      <div className="row wrap gap no-print">
        {incomplete > 0 && <div className="stat warn">⚠ {incomplete} participant{incomplete > 1 ? 's' : ''} still missing scores</div>}
        {rows.some((r) => r.tie) && <div className="stat warn">TIE — {canEdit ? 'set a tie order (1 = higher) to decide' : 'admin must decide'}</div>}
        <div className="spacer" />
        <button className="btn" onClick={exportSummary}>Export ranking (Excel CSV)</button>
        <button className="btn" onClick={exportDetail}>Export detailed scores</button>
        <button className="btn" onClick={() => window.print()}>Print / PDF</button>
      </div>
      <h2 className="print-only">{ev?.name} — {cat.name}</h2>
      <div className="table-wrap">
        <table className="grid results">
          <thead>
            <tr>
              <th>Rank</th><th className="left">Participant</th>
              {judges.map((j) => <th key={j.id}>{j.name}</th>)}
              <th>Total</th>
              {canEdit && <th className="no-print">Tie order</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.participant.id} className={r.tie ? 'tie' : ''}>
                <td className="rank">{r.rank}{r.tie && <span className="badge warn">TIE</span>}</td>
                <td className="left"><Who p={r.participant} size={32} /></td>
                {judges.map((j) => {
                  const sh = r.perJudge[j.id];
                  if (!sh) return <td key={j.id} className="muted">·</td>;
                  return <td key={j.id} className={sh.complete ? '' : 'muted'}>{sh.started ? fmt(sh.total) : '–'}</td>;
                })}
                <td className="total">{fmt(r.total)}</td>
                {canEdit && (
                  <td className="no-print">
                    {(r.tie || tiebreak[r.participant.id] !== undefined) && (
                      <input className="score-input small" type="number" min={1} value={tiebreak[r.participant.id] ?? ''}
                        onChange={(e) => setTie(r.participant.id, e.target.value)} />
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
