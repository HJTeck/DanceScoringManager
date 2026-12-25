import React, { useEffect, useRef, useState } from 'react';
import { useSync } from '../sync.js';
import { participantsOf, judgeSheet, showcaseRanking, maxTotalPerJudge, judgesForParticipant, mayFollowStage, stageIds } from '../../../shared/scoring.js';
import { deriveBracket, deriveSmoke, voteKey, canVote } from '../../../shared/battle.js';
import { TopBar, Tabs, Toasts, Loading, useStored, Who, Flag, Avatar, fmt, Empty } from '../ui.jsx';

function CriterionInput({ crit, value, step, disabled, onCommit }) {
  const [text, setText] = useState(value ?? '');
  const [prev, setPrev] = useState(value);
  if (prev !== value) { setPrev(value); setText(value ?? ''); }
  const commit = (v) => {
    if (String(v) === String(value ?? '')) return;
    if (onCommit(v === '' ? null : Number(v))) setText(value ?? '');
  };
  // Text typed but not saved yet (e.g. the screen changes while the keyboard is open) is saved, not lost.
  const latest = useRef();
  latest.current = { text, commit };
  useEffect(() => () => latest.current.commit(latest.current.text), []);

  // Tap: one step. Hold: keeps going, saved when you let go. An empty box starts in the middle.
  const hold = useRef({});
  const nextValue = (from, d) => {
    if (from === '') return Math.round(crit.max / 2 / step) * step;
    return Math.min(crit.max, Math.max(0, Math.round((Number(from) + d) / step) * step));
  };
  const stopHold = () => {
    const h = hold.current;
    clearTimeout(h.timer);
    clearInterval(h.repeat);
    if (h.active) commit(h.value);
    h.active = false;
  };
  useEffect(() => stopHold, []);
  const stepButton = (d, sign) => (
    <button className="btn step" disabled={disabled} aria-label={`${crit.name} ${d > 0 ? 'up' : 'down'}`}
      onPointerDown={(e) => {
        const h = hold.current;
        h.skipClick = false;
        h.value = text;
        h.timer = setTimeout(() => {
          h.active = h.skipClick = true;
          h.repeat = setInterval(() => { h.value = nextValue(h.value, d); setText(h.value); }, 90);
        }, 400);
      }}
      onPointerUp={stopHold} onPointerLeave={stopHold} onPointerCancel={stopHold}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (hold.current.skipClick) { hold.current.skipClick = false; return; }
        const v = nextValue(text, d);
        setText(v);
        commit(v);
      }}>{sign}</button>
  );
  return (
    <div className="crit-row">
      <div className="crit-name">{crit.name}<span className="muted small"> / {crit.max}</span></div>
      <div className="stepper">
        {stepButton(-step, '−')}
        <input className="score-input big" type="number" inputMode="decimal" step={step} min={0} max={crit.max}
          disabled={disabled} value={text} placeholder="–"
          onChange={(e) => setText(e.target.value)} onBlur={() => commit(text)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        {stepButton(step, '+')}
      </div>
    </div>
  );
}

// The battle this judge should be voting on in a category, or null.
function openVote(state, cat, judgeId) {
  const live = cat.live;
  if (!live?.matchId || !live.open) return null;
  const attempt = live.attempt || 0;
  const m = (cat.type === 'smoke' ? deriveSmoke(cat) : deriveBracket(cat)).matches[live.matchId];
  if (!m || m.winner || !canVote(cat, m.id, attempt)) return null;
  if (state.votes?.[voteKey(cat.id, m.id, attempt, judgeId)] !== undefined) return null;
  return { cat, m, key: `${cat.id}|${m.id}|${attempt}` };
}

const isTyping = () => document.activeElement?.classList?.contains('score-input') || false;

export default function JudgePage({ token }) {
  const sync = useSync(token);
  const [tab, setTab] = useStored('judge.tab', 'score');
  const [catId, setCatId] = useStored('judge.cat', '');
  const [sel, setSel] = useState({ id: '', chosen: false }); // dancer on the score sheet
  const busy = useRef(false); // the score sheet has unsent scores
  const voteKeys = useRef('');

  // Work out which battles are waiting for this judge's vote, before any early return (hooks order).
  const judgeId = sync.actor?.judgeId;
  const allCats = Object.values(sync.state?.categories || {}).filter((c) => c.judgeIds?.includes(judgeId));
  const waiting = allCats.map((c) => openVote(sync.state, c, judgeId)).filter(Boolean);
  const waitingKey = waiting.map((w) => w.key).join(',');
  const goVote = (w) => { setCatId(w.cat.id); setTab('battle'); setSel({ id: '', chosen: false }); };
  useEffect(() => {
    const known = voteKeys.current.split(',');
    voteKeys.current = waitingKey;
    const fresh = waiting.find((w) => !known.includes(w.key));
    // Jump to a battle that just opened, unless the judge is in the middle of something.
    const votingNow = waiting.some((w) => w !== fresh && w.cat.id === catId && (tab === 'battle' || w.cat.type === 'smoke'));
    if (fresh && !busy.current && !isTyping() && !votingNow) goVote(fresh);
  }, [waitingKey]);

  if (!sync.state || !sync.actor) return <Loading sync={sync} />;
  const { state, actor, dispatch } = sync;
  const me = state.judges[actor.judgeId];
  if (!me) return <div className="center-page"><div className="card narrow">You have been removed as a judge. Ask the admin.</div></div>;

  const cats = Object.values(state.categories).filter((c) => c.judgeIds?.includes(me.id) && ['showcase', 'battle', 'smoke'].includes(c.type))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const cat = state.categories[catId] && cats.find((c) => c.id === catId) ? state.categories[catId] : cats[0];

  return (
    <div className="app judge">
      <TopBar title={`Judge · ${me.name}`} sync={sync} />
      {cats.length > 1 && (
        <div className="cat-bar">
          {cats.map((c) => <button key={c.id} className={`chip ${c.id === cat?.id ? 'active' : ''}`} onClick={() => { setCatId(c.id); setSel({ id: '', chosen: false }); if (c.live?.open) setTab('battle'); }}>{c.name}{c.locked ? ' 🔒' : ''}</button>)}
        </div>
      )}
      {!cat ? <main className="content"><Empty>You are not assigned to any category yet. Please wait for the admin.</Empty></main> : (
        <>
          <Tabs value={cat.type === 'smoke' ? 'battle' : cat.type !== 'battle' && tab === 'battle' ? 'score' : tab} onChange={setTab}
            tabs={cat.type === 'smoke' ? [['battle', cat.live ? 'Battle 🔴' : 'Battle']] : cat.type === 'battle' ? [['battle', cat.live ? 'Battle 🔴' : 'Battle'], ['score', 'Audition'], ['ranking', 'My audition ranking']] : [['score', 'Score'], ['ranking', 'My ranking']]} />
          <main className="content">
            {cat.type === 'smoke' || (cat.type === 'battle' && tab === 'battle') ? <VotePanel state={state} cat={cat} me={me} dispatch={dispatch} />
              : tab === 'ranking' ? <MyRanking state={state} cat={cat} me={me} />
              : <ScoreSheet state={state} cat={cat} me={me} sel={sel} setSel={setSel} busy={busy} dispatch={dispatch} />}
          </main>
        </>
      )}
      {cat && <div className="vote-notices">
          {waiting.filter((w) => w.cat.id !== cat.id || (cat.type === 'battle' && tab !== 'battle')).map((w) => (
            <button key={w.key} className="banner vote-banner" onClick={() => goVote(w)}>
              🔴 Vote now: {state.participants[w.m.a]?.name} vs {state.participants[w.m.b]?.name} <span className="small">({w.cat.name})</span>
            </button>
          ))}
      </div>}
      <Toasts notices={sync.notices} />
    </div>
  );
}

function ScoreSheet({ state, cat, me, sel, setSel, busy, dispatch }) {
  const activeRef = useRef(null);
  const parts = participantsOf(state, cat.id).filter((p) => judgesForParticipant(cat, p).includes(me.id));
  const sheets = Object.fromEntries(parts.map((p) => [p.id, judgeSheet(state, cat, me.id, p.id)]));
  const onStage = stageIds(cat).find((id) => sheets[id]); // the dancer on stage who is this judge's to score
  const firstOpen = parts.find((p) => !sheets[p.id].submitted)?.id;
  const current = parts.find((p) => p.id === sel.id) || parts.find((p) => p.id === onStage) || parts.find((p) => p.id === firstOpen) || parts[0];
  const sh = current && sheets[current.id];
  const setPid = (id) => setSel({ id, chosen: id !== onStage }); // the judge picked this dancer

  // Stay on this dancer until the judge moves on. Without this, the MC pressing "Next performer"
  // would swap the sheet mid-scoring and points would land on the wrong dancer.
  useEffect(() => { if (current && sel.id !== current.id) setSel({ id: current.id, chosen: false }); }, [current?.id, sel.id]);
  useEffect(() => {
    if (!current || !onStage || onStage === current.id || !sheets[onStage]) return;
    if (mayFollowStage({ sheet: sh, typing: isTyping(), chosen: sel.chosen })) setSel({ id: onStage, chosen: false });
  }, [onStage]);
  useEffect(() => { activeRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [current?.id]);
  busy.current = !!sh && sh.started && !sh.submitted;
  useEffect(() => () => { busy.current = false; }, []);

  if (!parts.length) return <Empty>No dancers assigned to you yet.</Empty>;
  if (!cat.criteria?.length) return <Empty>The admin has not set the criteria yet.</Empty>;
  const locked = !!cat.locked;
  const step = cat.step || 0.25;
  const idx = parts.indexOf(current);
  const doneCount = parts.filter((p) => sheets[p.id].submitted).length;

  const setScore = (critId, value) => dispatch('score.set', { categoryId: cat.id, judgeId: me.id, participantId: current.id, criterionId: critId, value });

  function submit() {
    if (dispatch('score.submit', { categoryId: cat.id, judgeId: me.id, participantId: current.id, submitted: true })) return;
    // Back to whoever is on stage if they still need a score, otherwise the next open sheet.
    const stage = onStage !== current.id && parts.find((p) => p.id === onStage && !sheets[p.id].submitted);
    const next = stage || parts.slice(idx + 1).find((p) => !sheets[p.id].submitted);
    if (next) setSel({ id: next.id, chosen: false });
  }

  return (
    <div className="judge-layout">
      <aside className="judge-list">
        <div className="muted small">{doneCount}/{parts.length} submitted</div>
        {parts.map((p) => {
          const s = sheets[p.id];
          return (
            <button key={p.id} ref={p.id === current.id ? activeRef : null} className={`judge-item ${p.id === current.id ? 'active' : ''}`} onClick={() => setPid(p.id)}>
              <Avatar p={p} size={28} />
              <span className="grow left">#{p.number} {p.name}</span>
              {p.id === onStage && <span className="badge live">ON STAGE</span>}
              <span className={`dot ${s.submitted ? 'done' : s.started ? 'partial' : ''}`}>{s.submitted ? '✓' : ''}</span>
            </button>
          );
        })}
      </aside>

      <section className="card stack judge-sheet">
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
        {/* Below the scores on purpose: a notice above them would push the boxes down mid-tap. */}
        {onStage && onStage !== current.id && (
          <button className="banner" onClick={() => setPid(onStage)}>On stage now: #{state.participants[onStage]?.number} {state.participants[onStage]?.name} — {sh.started && !sh.submitted ? `finish #${current.number} first, or tap to switch` : 'tap to score'}</button>
        )}
      </section>
    </div>
  );
}

function MyRanking({ state, cat, me }) {
  const rows = showcaseRanking(state, cat.id, { onlyJudgeId: me.id }).filter((r) => judgesForParticipant(cat, r.participant).includes(me.id));
  return (
    <div className="card">
      <p className="muted small">Based on your own scores only. Other judges' scores are private.</p>
      <table className="grid results fit">
        <thead><tr><th>#</th><th className="left">Participant</th>{cat.criteria.map((k) => <th key={k.id} className="crit">{k.name}</th>)}<th>Total</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const sh = r.perJudge[me.id];
            return (
              <tr key={r.participant.id} className={sh.complete ? '' : 'muted'}>
                <td className="rank">{sh.started ? r.rank : '–'}</td>
                <td className="left">
                  <Who p={r.participant} size={28} />
                  {cat.criteria.length > 1 && <div className="crit-line muted small">{cat.criteria.map((k) => <span key={k.id}>{k.name} {fmt(sh.values[k.id])}</span>)}</div>}
                </td>
                {cat.criteria.map((k) => <td key={k.id} className="crit">{fmt(sh.values[k.id])}</td>)}
                <td className="total">{fmt(sh.total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function VotePanel({ state, cat, me, dispatch }) {
  const live = cat.live;
  const isSmoke = cat.type === 'smoke';
  const br = isSmoke ? deriveSmoke(cat) : deriveBracket(cat);
  const m = live && br.matches[live.matchId];
  if (!m) return <Empty>No battle is live right now. This screen updates automatically when the admin starts the next battle.</Empty>;
  const attempt = live.attempt || 0;
  const mine = state.votes?.[voteKey(cat.id, m.id, attempt, me.id)];
  const open = canVote(cat, m.id, attempt);
  const title = isSmoke ? `${cat.name} · Battle ${m.index + 1}` : `${br.rounds[m.round].name} · Battle ${m.index + 1}`;
  const vote = (choice) => dispatch('battle.vote', { categoryId: cat.id, matchId: m.id, attempt, judgeId: me.id, choice });
  const A = state.participants[m.a];
  const B = state.participants[m.b];
  return (
    <div className="vote-panel">
      <div className="row between">
        <b>{title}</b>
        <span className={`badge ${attempt ? 'warn' : 'live'}`}>{attempt ? 'EXTENSION ROUND' : 'MAIN ROUND'}</span>
      </div>
      {m.winner ? <div className="banner locked">Result: {state.participants[m.winner]?.name} wins</div>
        : !open ? <div className="banner locked">Voting is closed</div> : null}
      <div className="vote-buttons">
        <button className={`vote-btn ${mine === m.a ? 'chosen' : ''}`} disabled={!open} onClick={() => vote(m.a)}>
          <Avatar p={A} size={84} /><span className="num">#{A?.number}</span><span className="vote-name"><Flag p={A} />{A?.name}</span>
        </button>
        <button className={`vote-btn tie ${mine === 'tie' ? 'chosen' : ''}`} disabled={!open} onClick={() => vote('tie')}>TIE</button>
        <button className={`vote-btn ${mine === m.b ? 'chosen' : ''}`} disabled={!open} onClick={() => vote(m.b)}>
          <Avatar p={B} size={84} /><span className="num">#{B?.number}</span><span className="vote-name"><Flag p={B} />{B?.name}</span>
        </button>
      </div>
      <div className="muted center-text">{mine === undefined ? 'Tap your choice. You can change it until voting closes.' : `Your vote: ${mine === 'tie' ? 'TIE' : state.participants[mine]?.name} ✓`}</div>
    </div>
  );
}
