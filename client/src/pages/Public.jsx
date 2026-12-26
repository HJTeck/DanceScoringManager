// Public results page (/live): for the audience, on the venue Wi-Fi (hub) or anywhere (cloud copy).
// Shows only categories the admin published. Read only; no login.
import React, { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useSync } from '../sync.js';
import { Who, Flag, From, Avatar, Empty, fmt, sortedEvents, eventCategories, useStored } from '../ui.jsx';
import { participantsOf, stageIds } from '../../../shared/scoring.js';
import { deriveBracket, nextMatch, deriveSmoke } from '../../../shared/battle.js';
import { BracketTree } from '../views/Battle.jsx';
import { useTimer, clock } from '../views/Smoke.jsx';

const TYPE = { showcase: 'Showcase', battle: 'Battle', smoke: '7 to Smoke' };

export default function PublicPage() {
  const sync = useSync('public');
  const { eventId } = useParams();
  const nav = useNavigate();
  const [catPick, setCatPick] = useStored('public.cat', '');
  const state = sync.state;

  const events = state ? sortedEvents(state) : [];
  const event = (eventId && state?.events[eventId]) || events[0];
  const cats = event ? eventCategories(state, event.id) : [];
  const cat = cats.find((c) => c.id === catPick) || cats[0];
  useEffect(() => { document.title = event ? `${event.name} · Live results` : 'Live results'; }, [event?.name]);

  return (
    <div className="app public">
      <header className="topbar">
        <div className="topbar-title">{event?.name || 'Live results'}</div>
        <div className="topbar-right">
          <span className={`pill status-${sync.status === 'online' ? 'online' : 'offline'}`}>{sync.status === 'online' ? '● Live' : 'Reconnecting…'}</span>
        </div>
      </header>
      <main className="content">
        {!state && <div className="muted">Loading…</div>}
        {state && !events.length && <Empty>No results published yet. Check back soon.</Empty>}
        {events.length > 1 && (
          <div className="cat-bar">
            {events.map((e) => (
              <button key={e.id} className={`chip ${e.id === event?.id ? 'active' : ''}`} onClick={() => nav(`/live/${e.id}`)}>
                {e.name}{e.date ? <span className="muted small"> {e.date}</span> : null}
              </button>
            ))}
          </div>
        )}
        {cats.length > 1 && (
          <div className="cat-bar">
            {cats.map((c) => <button key={c.id} className={`chip ${c.id === cat?.id ? 'active' : ''}`} onClick={() => setCatPick(c.id)}>{c.name}</button>)}
          </div>
        )}
        {cat && (
          <section className="stack">
            <h2>{cat.name} <span className="muted small">{TYPE[cat.type] || ''}</span></h2>
            {cat.type === 'smoke' ? <PublicSmoke state={state} cat={cat} />
              : cat.type === 'battle' ? <PublicBattle state={state} cat={cat} />
                : <PublicShowcase state={state} cat={cat} />}
          </section>
        )}
      </main>
    </div>
  );
}

// Totals are worked out by the hub/cloud; individual judges' scores are never sent here.
const rankingOf = (state, cat) => (state.rankings?.[cat.id] || []).map((r) => ({ ...r, participant: state.participants[r.id] })).filter((r) => r.participant);

// On stage now and the next five to get ready: one list, or one per judge when several dance together.
function NowNext({ state, cat }) {
  const P = (id) => state.participants[id];
  const lanes = (state.lanes?.[cat.id] || []).map((l) => ({ now: P(l.now), next: l.next.map(P).filter(Boolean) }));
  if (!lanes.some((l) => l.now)) return null; // not started, or over
  return (
    <div className="pub-lanes">
      {lanes.map(({ now, next }, i) => (
        <div key={i} className="pub-now card">
          {now && <div><div className="muted small">ON STAGE NOW</div><Who p={now} size={48} /></div>}
          {next.length > 0 && <div><div className="muted small">UP NEXT</div>{next.map((p) => <div key={p.id} className="pub-next"><b>#{p.number}</b><span><Flag p={p} />{p.name}</span></div>)}</div>}
        </div>
      ))}
    </div>
  );
}

// Two screens: the order dancers go on stage, and (once the admin picks "Results") ranking and scores.
function PublicShowcase({ state, cat }) {
  const [screen, setScreen] = useStored('public.screen', 'order');
  const published = cat.public === 'results';
  const shown = published ? screen : 'order';
  return (
    <>
      {published && (
        <nav className="tabs">
          {[['order', 'Running order'], ['scores', 'Ranking & scores']].map(([v, l]) => (
            <button key={v} className={shown === v ? 'active' : ''} onClick={() => setScreen(v)}>{l}</button>
          ))}
        </nav>
      )}
      {shown === 'scores' ? <PublicRanking state={state} cat={cat} /> : <PublicOrder state={state} cat={cat} />}
    </>
  );
}

function PublicOrder({ state, cat }) {
  return (
    <>
      <NowNext state={state} cat={cat} />
      <h3>Running order</h3>
      <ol className="pub-list">
        {participantsOf(state, cat.id).map((p) => <li key={p.id} className={stageIds(cat).includes(p.id) ? 'on-stage' : ''}><Who p={p} size={36} /></li>)}
      </ol>
      {cat.public !== 'results' && <p className="muted small">Scores will appear here once the organiser publishes the results.</p>}
    </>
  );
}

function PublicRanking({ state, cat }) {
  const rows = rankingOf(state, cat);
  return (
    <div className="table-wrap">
      <table className="grid results fit">
        <thead><tr><th>Rank</th><th className="left">Dancer</th><th>Total</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.participant.id} className={r.rank === 1 ? 'first' : ''}>
              <td className="rank">{r.rank}{r.tie ? <span className="badge warn">TIE</span> : null}</td>
              <td className="left"><Who p={r.participant} size={36} /></td>
              <td className="total">{fmt(r.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Versus({ state, m, label }) {
  const A = state.participants[m.a];
  const B = state.participants[m.b];
  return (
    <div className="pub-vs card">
      <div className="muted small">{label}</div>
      <div className="pub-vs-row">
        <div className="pub-vs-side"><Avatar p={A} size={64} /><b>{A?.name}</b><span className="muted small"><From p={A} /></span></div>
        <div className="pub-vs-mid">VS</div>
        <div className="pub-vs-side"><Avatar p={B} size={64} /><b>{B?.name}</b><span className="muted small"><From p={B} /></span></div>
      </div>
    </div>
  );
}

function PublicBattle({ state, cat }) {
  const br = deriveBracket(cat);
  const liveM = cat.live?.matchId && br.matches[cat.live.matchId];
  const m = liveM && !liveM.winner ? liveM : nextMatch(br);
  const audition = cat.public === 'results' ? rankingOf(state, cat) : [];
  return (
    <>
      {br.champion && <div className="champion">🏆 Champion: <b><Flag p={state.participants[br.champion]} />{state.participants[br.champion]?.name}</b></div>}
      {m && <Versus state={state} m={m} label={liveM && !liveM.winner ? 'BATTLING NOW' : 'NEXT BATTLE'} />}
      {br.rounds.length ? <div className="bracket-scroll"><BracketTree state={state} cat={cat} /></div> : (
        <>
          <NowNext state={state} cat={cat} />
          <p className="muted">Audition round. The bracket appears here once the qualifiers are picked.</p>
          <ol className="pub-list">
            {participantsOf(state, cat.id).map((p) => <li key={p.id} className={stageIds(cat).includes(p.id) ? 'on-stage' : ''}><Who p={p} size={32} /></li>)}
          </ol>
        </>
      )}
      {audition.length > 0 && audition.some((r) => r.total > 0) && (
        <details className="card">
          <summary>Audition scores</summary>
          <div className="table-wrap">
            <table className="grid results fit">
              <thead><tr><th>Rank</th><th className="left">Dancer</th><th>Total</th></tr></thead>
              <tbody>{audition.map((r) => <tr key={r.participant.id}><td className="rank">{r.rank}</td><td className="left"><Who p={r.participant} size={28} /></td><td className="total">{fmt(r.total)}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}

function PublicSmoke({ state, cat }) {
  const sm = deriveSmoke(cat);
  const remaining = useTimer(cat.smoke?.timer);
  if (!sm.started) {
    return (
      <>
        <p className="muted">Starting soon. First to {sm.target} points wins.</p>
        <ol className="pub-list">{participantsOf(state, cat.id).map((p) => <li key={p.id}><Who p={p} size={36} /></li>)}</ol>
      </>
    );
  }
  return (
    <>
      {sm.champion && <div className="champion">🏆 Champion: <b><Flag p={state.participants[sm.champion]} />{state.participants[sm.champion]?.name}</b></div>}
      {!sm.champion && remaining !== null && <div className="pub-timer">{clock(remaining)}</div>}
      {sm.current && <Versus state={state} m={sm.current} label={`BATTLE ${sm.current.index + 1}`} />}
      <div className="table-wrap">
        <table className="grid results fit">
          <thead><tr><th className="left">Dancer</th><th>Points</th></tr></thead>
          <tbody>
            {sm.standings.map((x) => (
              <tr key={x.id} className={x.id === sm.champion ? 'first' : ''}>
                <td className="left"><Who p={state.participants[x.id]} size={32} /></td>
                <td className="total">{x.out && <span className="badge">Out</span>} {x.points} <span className="muted small">/ {sm.target}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
