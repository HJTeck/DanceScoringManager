// 7 to Smoke views: admin/monitor run panel, results, and the LED board.
import React, { useEffect, useState } from 'react';
import { newId } from '../../../shared/model.js';
import { participantsOf } from '../../../shared/scoring.js';
import { deriveSmoke, tally, timerRemaining, MAX_EXTENSIONS, voteKey } from '../../../shared/battle.js';
import { hubNow } from '../sync.js';
import { Who, Flag, From, Avatar, Empty, downloadFile, csv } from '../ui.jsx';
import { VoteTable } from './Battle.jsx';

const label = (state, id) => (id ? `#${state.participants[id]?.number} ${state.participants[id]?.name}` : '—');

// Re-renders while the timer runs; returns ms remaining (or null when there is no time limit).
export function useTimer(timer) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!timer?.startedAt) return;
    const t = setInterval(() => tick((x) => x + 1), 250);
    return () => clearInterval(t);
  }, [timer?.startedAt]);
  return timerRemaining(timer, hubNow());
}

export const clock = (ms) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function Pips({ n, target }) {
  return <span className="pips">{Array.from({ length: target }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</span>;
}

export function SmokeRun({ state, catId, canEdit, dispatch }) {
  const cat = state.categories[catId];
  const sm = deriveSmoke(cat);
  const remaining = useTimer(cat.smoke?.timer);
  const parts = participantsOf(state, catId);

  if (!sm.started) {
    return (
      <div className="card stack">
        <h2>7 to Smoke — not started</h2>
        <p className="muted">First to <b>{sm.target}</b> points wins{cat.timeLimitMin ? `, or most points after ${cat.timeLimitMin} minutes` : ' (no time limit)'}. Change this in Setup.</p>
        <h3>Starting queue</h3>
        {parts.map((p, i) => <div key={p.id} className="row gap"><b className="seed">{i + 1}</b><Who p={p} size={28} /></div>)}
        {!parts.length && <Empty>Add dancers in Setup.</Empty>}
        {!(cat.judgeIds || []).length && <div className="warn">Tick the judges for this category in Setup.</div>}
        {canEdit && <button className="btn primary big" disabled={parts.length < 2}
          onClick={() => dispatch('smoke.set', { categoryId: cat.id, start: { id: newId('sm'), queue: parts.map((p) => p.id) } })}>Start 7 to Smoke</button>}
      </div>
    );
  }

  const timer = cat.smoke.timer;
  const timeUp = remaining === 0;
  const top = sm.standings[0]?.points ?? 0;
  const leaders = sm.standings.filter((x) => x.points === top);

  return (
    <div className="run-grid">
      <section className="card stack">
        {sm.champion && <div className="champion">🏆 Champion: <b>{label(state, sm.champion)}</b>{sm.finished?.reason === 'time' ? ' (time limit)' : ''}</div>}
        {timer && (
          <div className={`smoke-timer ${timeUp ? 'up' : ''}`}>
            <div className="big-clock">{timeUp ? "TIME'S UP" : clock(remaining)}</div>
            {canEdit && !sm.champion && (
              <div className="row gap center">
                {timer.startedAt ? <button className="btn" onClick={() => dispatch('smoke.set', { categoryId: cat.id, timer: 'pause' })}>Pause</button>
                  : <button className="btn primary" disabled={timeUp} onClick={() => dispatch('smoke.set', { categoryId: cat.id, timer: 'start' })}>{timer.elapsedMs ? 'Resume' : 'Start timer'}</button>}
                <button className="btn" onClick={() => confirm('Reset the timer to the full time?') && dispatch('smoke.set', { categoryId: cat.id, timer: 'reset' })}>Reset</button>
              </div>
            )}
          </div>
        )}
        {canEdit && timeUp && !sm.champion && (
          <div className="stack reveal-box">
            <b>Time is up — most points wins.</b>
            {leaders.length > 1 && <span className="warn small">Tied on {top} points: choose the winner.</span>}
            <div className="row wrap gap">
              {leaders.map((x) => <button key={x.id} className="btn primary" onClick={() => { dispatch('smoke.set', { categoryId: cat.id, timer: 'pause', finished: { winner: x.id, reason: 'time' } }); dispatch('battle.live', { categoryId: cat.id, live: null }); }}>Declare {label(state, x.id)}</button>)}
            </div>
          </div>
        )}
        <h3>Points (first to {sm.target})</h3>
        {sm.standings.map((x) => {
          const inBattle = sm.current && (sm.current.a === x.id || sm.current.b === x.id);
          return (
            <div key={x.id} className={`row gap smoke-row ${inBattle ? 'battling' : ''} ${sm.champion === x.id ? 'champ' : ''}`}>
              <Who p={state.participants[x.id]} size={28} />
              <span className="grow" />
              <Pips n={x.points} target={sm.target} />
              <b className="pts">{x.points}</b>
            </div>
          );
        })}
        <h3>Queue</h3>
        <div className="queue">
          {sm.queue.map((id, i) => <span key={id} className={`chip ${i < 2 && !sm.champion ? 'active' : ''}`}>{i + 1}. {state.participants[id]?.name}</span>)}
        </div>
        {canEdit && (
          <div className="row wrap gap">
            <button className="btn small" disabled={!sm.history.length && !sm.finished} onClick={() => confirm('Undo the last result?') && dispatch('smoke.undo', { categoryId: cat.id })}>Undo last result</button>
            <button className="btn small danger" onClick={() => confirm('Restart 7 to Smoke from zero? All points are cleared.') && dispatch('smoke.set', { categoryId: cat.id, start: { id: newId('sm'), queue: parts.map((p) => p.id) } })}>Restart</button>
            <button className="btn small danger" onClick={() => confirm('Go back to "not started"? All points are cleared, and you can change the dancer list in Setup.') && dispatch('smoke.set', { categoryId: cat.id, clear: true })}>Back to not started</button>
          </div>
        )}
      </section>
      <section className="card stack">
        {sm.current ? <SmokeLive state={state} cat={cat} sm={sm} canEdit={canEdit} dispatch={dispatch} /> : <Empty>7 to Smoke is finished.</Empty>}
      </section>
    </div>
  );
}

function SmokeLive({ state, cat, sm, canEdit, dispatch }) {
  const m = sm.current;
  const live = cat.live?.matchId === m.id ? cat.live : null;
  const attempt = live?.attempt || 0;
  const t = tally(state, cat, m, attempt);
  const setLive = (patch) => dispatch('battle.live', { categoryId: cat.id, live: patch });
  const vote = (judgeId, choice) => dispatch('battle.vote', { categoryId: cat.id, matchId: m.id, attempt, judgeId, choice });
  const winnerId = t.outcome === 'a' ? m.a : t.outcome === 'b' ? m.b : null;

  function decide(winner, method) {
    if (dispatch('smoke.result', { categoryId: cat.id, matchId: m.id, winner, method })) return;
    const champ = (sm.points[winner] || 0) + 1 >= sm.target;
    if (champ && cat.smoke.timer?.startedAt) dispatch('smoke.set', { categoryId: cat.id, timer: 'pause' });
    setLive(champ ? { matchId: m.id, open: false, revealed: true } : { matchId: `${cat.smoke.id}:s${m.index + 1}`, attempt: 0, open: true, revealed: false });
  }

  return (
    <div className="stack">
      <div className="row between">
        <h2>Battle {m.index + 1}</h2>
        {live && <span className={`badge ${attempt ? 'warn' : 'live'}`}>{attempt ? 'EXTENSION' : 'VOTING ' + (live.open ? 'OPEN' : 'CLOSED')}</span>}
      </div>
      <div className="vs-big">
        <div className="side"><Avatar p={state.participants[m.a]} size={72} /><b><Flag p={state.participants[m.a]} />{label(state, m.a)}</b><span className="muted small">{sm.points[m.a]} pts · staying on</span><span className="count">{t.a}</span></div>
        <div className="vs">VS<div className="muted small">tie {t.tie}</div></div>
        <div className="side"><Avatar p={state.participants[m.b]} size={72} /><b><Flag p={state.participants[m.b]} />{label(state, m.b)}</b><span className="muted small">{sm.points[m.b]} pts · challenger</span><span className="count">{t.b}</span></div>
      </div>
      {!live ? (
        canEdit ? <button className="btn primary big" onClick={() => setLive({ matchId: m.id, attempt: 0, open: true, revealed: false })}>Open voting for this battle</button>
          : <div className="muted">Voting not open yet.</div>
      ) : (
        <>
          <VoteTable state={state} cat={cat} m={m} t={t} canEdit={canEdit} vote={vote} />
          <div className="stat">
            {!t.allIn ? `Waiting for ${t.total - t.cast} vote${t.total - t.cast === 1 ? '' : 's'}`
              : t.outcome === 'tie' ? (attempt < MAX_EXTENSIONS ? 'TIE → extension round' : 'Still tied after extension → admin decides')
              : <>Majority: <b>{label(state, winnerId)}</b></>}
          </div>
          {canEdit && (
            <div className="stack">
              <div className="row wrap gap">
                <button className="btn" onClick={() => setLive({ open: !live.open })}>{live.open ? 'Close voting' : 'Reopen voting'}</button>
                <button className={`btn ${live.revealed ? '' : 'primary'}`} onClick={() => setLive({ revealed: !live.revealed })}>{live.revealed ? 'Hide votes on screen' : 'Reveal votes on screen'}</button>
              </div>
              {t.allIn && t.outcome !== 'tie' && <button className="btn primary big" onClick={() => decide(winnerId, 'votes')}>Confirm: {label(state, winnerId)} +1 point</button>}
              {t.allIn && t.outcome === 'tie' && attempt < MAX_EXTENSIONS && (
                <button className="btn primary big" onClick={() => setLive({ attempt: attempt + 1, open: true, revealed: false })}>Start extension round</button>
              )}
            </div>
          )}
        </>
      )}
      {canEdit && (
        <div className="row wrap gap">
          <span className="muted small">Admin decides:</span>
          <button className="btn small" onClick={() => decide(m.a, 'admin')}>{label(state, m.a)} wins</button>
          <button className="btn small" onClick={() => decide(m.b, 'admin')}>{label(state, m.b)} wins</button>
        </div>
      )}
    </div>
  );
}

export function SmokeResults({ state, catId }) {
  const cat = state.categories[catId];
  const sm = deriveSmoke(cat);
  if (!sm.started) return <Empty>7 to Smoke has not started.</Empty>;
  const judges = (cat.judgeIds || []).map((j) => state.judges[j]).filter(Boolean);
  const ev = state.events[cat.eventId];
  const base = `${ev?.name || 'event'} - ${cat.name}`.replace(/[\\/:*?"<>|]/g, '');
  const votesFor = (m, a) => judges.map((j) => {
    const v = state.votes?.[voteKey(cat.id, m.id, a, j.id)];
    return v === undefined ? '' : v === 'tie' ? 'Tie' : `#${state.participants[v]?.number}`;
  });
  // Champion is 1st (even if declared at time-up); everyone else by points, equal points share a rank.
  const ranked = [];
  if (sm.champion) ranked.push({ id: sm.champion, points: sm.points[sm.champion], rank: 1 });
  const offset = ranked.length;
  sm.standings.filter((x) => x.id !== sm.champion).forEach((x, i, arr) => {
    const prev = ranked[ranked.length - 1];
    ranked.push({ ...x, rank: i > 0 && arr[i - 1].points === x.points ? prev.rank : i + 1 + offset });
  });

  function exportCsv() {
    const rows = [['Final standings'], ['Rank', 'Dancer', 'Points'], ...ranked.map((x) => [x.rank, label(state, x.id), x.points]), [],
      ['Battle log'], ['Battle', 'Staying on', 'Challenger', 'Winner', 'Decided by', ...judges.map((j) => `${j.name} (main)`), ...judges.map((j) => `${j.name} (ext)`)],
      ...sm.history.map((m) => [m.index + 1, label(state, m.a), label(state, m.b), label(state, m.winner), m.method === 'admin' ? 'Admin' : 'Judges', ...votesFor(m, 0), ...votesFor(m, 1)])];
    if (sm.champion) rows.push([], ['Champion', label(state, sm.champion), sm.finished?.reason === 'time' ? 'time limit' : `first to ${sm.target}`]);
    downloadFile(`${base} - 7 to smoke.csv`, csv(rows));
  }

  return (
    <div className="stack printable">
      <div className="row wrap gap no-print"><span className="spacer" />
        <button className="btn" onClick={exportCsv}>Export standings & battle log (Excel CSV)</button>
        <button className="btn" onClick={() => window.print()}>Print / PDF</button>
      </div>
      <h2 className="print-only">{ev?.name} — {cat.name}</h2>
      {sm.champion && <div className="champion">🏆 Champion: <b>{label(state, sm.champion)}</b></div>}
      <div className="table-wrap">
        <table className="grid results">
          <thead><tr><th>Rank</th><th className="left">Dancer</th><th>Points</th></tr></thead>
          <tbody>{ranked.map((x) => <tr key={x.id}><td className="rank">{x.rank}</td><td className="left"><Who p={state.participants[x.id]} size={28} /></td><td className="total">{x.points}</td></tr>)}</tbody>
        </table>
      </div>
      <h3>Battle log</h3>
      <div className="table-wrap">
        <table className="grid">
          <thead><tr><th>#</th><th className="left">Staying on</th><th className="left">Challenger</th><th className="left">Winner</th><th>By</th></tr></thead>
          <tbody>{sm.history.map((m) => (
            <tr key={m.id}><td>{m.index + 1}</td><td className="left">{label(state, m.a)}</td><td className="left">{label(state, m.b)}</td><td className="left win">{label(state, m.winner)}</td><td>{m.method === 'admin' ? 'Admin' : 'Judges'}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------- LED board ----------------
function ScrPhoto({ p }) {
  return p?.photo ? <img className="scr-photo mid" src={p.photo} alt="" /> : <div className="scr-photo mid placeholder">#{p?.number}</div>;
}

export function SmokeScreen({ state, cat }) {
  const sm = deriveSmoke(cat);
  const remaining = useTimer(cat.smoke?.timer);
  if (!sm.started) return <div className="scr-center"><div className="scr-title">{cat.name}</div><div className="scr-sub">First to {sm.target} · starting soon</div></div>;

  if (sm.champion) {
    const p = state.participants[sm.champion];
    return (
      <div className="scr-center fade-in">
        <div className="scr-label">{cat.name.toUpperCase()} CHAMPION</div>
        {p?.photo ? <img className="scr-photo big" src={p.photo} alt="" /> : <div className="scr-photo big placeholder">#{p?.number}</div>}
        <div className="scr-big-name scr-gold">{p?.name}</div>
        <div className="scr-sub"><From p={p} /></div>
        <div className="scr-sub">{sm.points[sm.champion]} points</div>
      </div>
    );
  }

  const m = sm.current;
  const live = cat.live?.matchId === m.id ? cat.live : null;
  const t = tally(state, cat, m, live?.attempt || 0);
  const A = state.participants[m.a];
  const B = state.participants[m.b];
  return (
    <div className="scr-smoke">
      <div className="scr-smoke-head">
        <div className="scr-heading">{cat.name} · First to {sm.target}</div>
        {remaining !== null && <div className={`scr-clock ${remaining === 0 ? 'up' : remaining < 60000 ? 'low' : ''}`}>{remaining === 0 ? "TIME'S UP" : clock(remaining)}</div>}
      </div>
      <div className="scr-smoke-body">
        <div className="scr-smoke-battle fade-in" key={m.id + (live?.attempt || 0)}>
          <div className="scr-side"><ScrPhoto p={A} /><div className="scr-mid-name">{A?.name}</div><div className="scr-sub"><From p={A} /></div><div className="scr-sub">{sm.points[m.a]} pts</div>{live?.revealed && <div className="scr-votes">{t.a}</div>}</div>
          <div className="scr-vs">VS{live?.attempt ? <div className="scr-sub">EXTENSION</div> : null}</div>
          <div className="scr-side"><ScrPhoto p={B} /><div className="scr-mid-name">{B?.name}</div><div className="scr-sub"><From p={B} /></div><div className="scr-sub">{sm.points[m.b]} pts</div>{live?.revealed && <div className="scr-votes">{t.b}</div>}</div>
        </div>
        <div className="scr-points">
          {sm.standings.map((x) => (
            <div key={x.id} className={`scr-pt-row ${x.id === m.a || x.id === m.b ? 'battling' : ''}`}>
              <span className="scr-pt-name"><Flag p={state.participants[x.id]} />{state.participants[x.id]?.name}</span>
              <Pips n={x.points} target={sm.target} />
            </div>
          ))}
          <div className="scr-sub scr-up-next">Up next: {state.participants[sm.queue[2]]?.name || '—'}</div>
        </div>
      </div>
    </div>
  );
}
