import React, { useState } from 'react';
import { useSync } from '../sync.js';
import { participantsOf, judgeSheet, showcaseRanking, maxTotalPerJudge } from '../../../shared/scoring.js';
import { TopBar, Tabs, Toasts, Loading, useStored, Who, Avatar, fmt, Empty } from '../ui.jsx';

function CriterionInput({ crit, value, step, disabled, onCommit }) {
  const [text, setText] = useState(value ?? '');
  const [prev, setPrev] = useState(value);
  if (prev !== value) { setPrev(value); setText(value ?? ''); }
  const commit = (v) => {
    if (String(v) === String(value ?? '')) return;
    if (onCommit(v === '' ? null : Number(v))) setText(value ?? '');
  };
  const bump = (d) => {
    const cur = text === '' ? (d > 0 ? -step : crit.max + step) : Number(text);
    const v = Math.min(crit.max, Math.max(0, Math.round((cur + d) / step) * step));
    setText(v);
    commit(v);
  };
  return (
    <div className="crit-row">
      <div className="crit-name">{crit.name}<span className="muted small"> / {crit.max}</span></div>
      <div className="stepper">
        <button className="btn step" disabled={disabled} onClick={() => bump(-step)}>−</button>
        <input className="score-input big" type="number" inputMode="decimal" step={step} min={0} max={crit.max}
          disabled={disabled} value={text} placeholder="–"
          onChange={(e) => setText(e.target.value)} onBlur={() => commit(text)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <button className="btn step" disabled={disabled} onClick={() => bump(step)}>+</button>
      </div>
    </div>
  );
}

export default function JudgePage({ token }) {
  const sync = useSync(token);
  const [tab, setTab] = useStored('judge.tab', 'score');
  const [catId, setCatId] = useStored('judge.cat', '');
  const [pid, setPid] = useState('');
  if (!sync.state || !sync.actor) return <Loading sync={sync} />;
  const { state, actor, dispatch } = sync;
  const me = state.judges[actor.judgeId];
  if (!me) return <div className="center-page"><div className="card narrow">You have been removed as a judge. Ask the admin.</div></div>;

  const cats = Object.values(state.categories).filter((c) => c.judgeIds?.includes(me.id) && c.type === 'showcase')
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const cat = state.categories[catId] && cats.find((c) => c.id === catId) ? state.categories[catId] : cats[0];

  return (
    <div className="app judge">
      <TopBar title={`Judge · ${me.name}`} sync={sync} />
      {cats.length > 1 && (
        <div className="cat-bar">
          {cats.map((c) => <button key={c.id} className={`chip ${c.id === cat?.id ? 'active' : ''}`} onClick={() => { setCatId(c.id); setPid(''); }}>{c.name}{c.locked ? ' 🔒' : ''}</button>)}
        </div>
      )}
      {!cat ? <main className="content"><Empty>You are not assigned to any category yet. Please wait for the admin.</Empty></main> : (
        <>
          <Tabs value={tab} onChange={setTab} tabs={[['score', 'Score'], ['ranking', 'My ranking']]} />
          <main className="content">
            {tab === 'score' ? <ScoreSheet state={state} cat={cat} me={me} pid={pid} setPid={setPid} dispatch={dispatch} />
              : <MyRanking state={state} cat={cat} me={me} />}
          </main>
        </>
      )}
      <Toasts notices={sync.notices} />
    </div>
  );
}

function ScoreSheet({ state, cat, me, pid, setPid, dispatch }) {
  const parts = participantsOf(state, cat.id);
  if (!parts.length) return <Empty>No participants yet.</Empty>;
  if (!cat.criteria?.length) return <Empty>The admin has not set the criteria yet.</Empty>;
  const sheets = Object.fromEntries(parts.map((p) => [p.id, judgeSheet(state, cat, me.id, p.id)]));
  const onStage = cat.stage?.currentId;
  const firstOpen = parts.find((p) => !sheets[p.id].submitted)?.id;
  const current = parts.find((p) => p.id === pid) || parts.find((p) => p.id === (onStage || firstOpen)) || parts[0];
  const sh = sheets[current.id];
  const locked = !!cat.locked;
  const step = cat.step || 0.25;
  const idx = parts.indexOf(current);
  const doneCount = parts.filter((p) => sheets[p.id].submitted).length;

  const setScore = (critId, value) => dispatch('score.set', { categoryId: cat.id, judgeId: me.id, participantId: current.id, criterionId: critId, value });

  function submit() {
    if (dispatch('score.submit', { categoryId: cat.id, judgeId: me.id, participantId: current.id, submitted: true })) return;
    const next = parts.slice(idx + 1).find((p) => !sheets[p.id].submitted);
    if (next) setPid(next.id);
  }

  return (
    <div className="judge-layout">
      <aside className="judge-list">
        <div className="muted small">{doneCount}/{parts.length} submitted</div>
        {parts.map((p) => {
          const s = sheets[p.id];
          return (
            <button key={p.id} className={`judge-item ${p.id === current.id ? 'active' : ''}`} onClick={() => setPid(p.id)}>
              <Avatar p={p} size={28} />
              <span className="grow left">#{p.number} {p.name}</span>
              {p.id === onStage && <span className="badge live">ON STAGE</span>}
              <span className={`dot ${s.submitted ? 'done' : s.started ? 'partial' : ''}`}>{s.submitted ? '✓' : ''}</span>
            </button>
          );
        })}
      </aside>

      <section className="card stack judge-sheet">
        {onStage && onStage !== current.id && (
          <button className="banner" onClick={() => setPid(onStage)}>On stage now: #{state.participants[onStage]?.number} {state.participants[onStage]?.name} — tap to score</button>
        )}
        {locked && <div className="banner locked">🔒 Scoring is locked by the admin</div>}
        <div className="sheet-head">
          <Who p={current} size={64} />
          {sh.submitted && <span className="badge ok">Submitted ✓</span>}
        </div>
        {cat.criteria.map((k) => (
          <CriterionInput key={k.id + current.id} crit={k} step={step} value={sh.values[k.id]} disabled={locked} onCommit={(v) => setScore(k.id, v)} />
        ))}
        <div className="sheet-total">Total <b>{fmt(sh.total)}</b><span className="muted"> / {maxTotalPerJudge(cat)}</span></div>
        <div className="row gap">
          <button className="btn" disabled={idx === 0} onClick={() => setPid(parts[idx - 1].id)}>◀ Prev</button>
          <button className="btn primary grow big" disabled={locked || !sh.complete} onClick={submit}>
            {sh.submitted ? 'Submitted ✓ (edits save automatically)' : sh.complete ? 'Submit & next' : `Fill all ${cat.criteria.length} scores`}
          </button>
          <button className="btn" disabled={idx === parts.length - 1} onClick={() => setPid(parts[idx + 1].id)}>Next ▶</button>
        </div>
      </section>
    </div>
  );
}

function MyRanking({ state, cat, me }) {
  const rows = showcaseRanking(state, cat.id, { onlyJudgeId: me.id });
  return (
    <div className="card">
      <p className="muted small">Based on your own scores only. Other judges' scores are private.</p>
      <table className="grid results">
        <thead><tr><th>#</th><th className="left">Participant</th>{cat.criteria.map((k) => <th key={k.id}>{k.name}</th>)}<th>Total</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const sh = r.perJudge[me.id];
            return (
              <tr key={r.participant.id} className={sh.complete ? '' : 'muted'}>
                <td className="rank">{sh.started ? r.rank : '–'}</td>
                <td className="left"><Who p={r.participant} size={28} /></td>
                {cat.criteria.map((k) => <td key={k.id}>{fmt(sh.values[k.id])}</td>)}
                <td className="total">{fmt(sh.total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
