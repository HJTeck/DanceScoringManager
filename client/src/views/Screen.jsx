// What the LED screen shows. Pure function of state, so the admin can preview it exactly.
import React, { useEffect, useState } from 'react';
import { showcaseRanking, participantsOf } from '../../../shared/scoring.js';
import { fmt, Flag, From } from '../ui.jsx';
import { fromText } from '../../../shared/countries.js';
import { deriveBracket, tally, nextMatch } from '../../../shared/battle.js';
import { BracketTree } from './Battle.jsx';
import { SmokeScreen } from './Smoke.jsx';

function Photo({ p, className = '' }) {
  return p?.photo
    ? <img className={`scr-photo ${className}`} src={p.photo} alt="" />
    : <div className={`scr-photo placeholder ${className}`}>#{p?.number}</div>;
}

function Slides({ slides, seconds }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (slides.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % slides.length), (seconds || 8) * 1000);
    return () => clearInterval(t);
  }, [slides.length, seconds]);
  if (!slides.length) return <div className="scr-center scr-muted">No sponsor slides uploaded</div>;
  return <img key={slides[i % slides.length]} className="scr-slide fade-in" src={slides[i % slides.length]} alt="" />;
}

function Ranking({ state, cat, d }) {
  const rows = showcaseRanking(state, cat.id);
  const top = Math.min(Number(d.top) || rows.length, rows.length);
  const shown = rows.slice(0, top);
  const reveal = Math.min(d.revealCount ?? top, top);
  const firstRevealed = top - reveal; // rows at index >= this are visible
  const cols = shown.length > 8 ? 2 : 1;
  return (
    <div className="scr-ranking">
      <div className="scr-heading">{cat.name} — Results</div>
      <div className={`scr-rows cols-${cols}`} style={{ gridTemplateRows: `repeat(${Math.max(cols === 2 ? Math.ceil(shown.length / 2) : shown.length, 5)}, 1fr)` }}>
        {shown.map((r, i) => {
          const visible = i >= firstRevealed;
          const isNewest = i === firstRevealed && reveal > 0 && reveal < top + 1;
          return (
            <div key={r.participant.id} className={`scr-row ${visible ? 'shown' : 'hidden'} ${i === 0 && visible ? 'winner' : ''} ${isNewest ? 'pop' : ''}`}>
              <div className="scr-rank">{r.rank}</div>
              {visible ? (
                <>
                  <Photo p={r.participant} className="small" />
                  <div className="scr-name">{r.participant.name}<div className="scr-sub"><From p={r.participant} /></div></div>
                  {d.showScores !== false && <div className="scr-score">{fmt(r.total)}</div>}
                </>
              ) : <div className="scr-name scr-muted">? ? ?</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Stage({ state, cat }) {
  const order = participantsOf(state, cat.id);
  const cur = state.participants[cat.stage?.currentId];
  const nextId = cat.stage?.nextId ?? (cur ? order[order.findIndex((p) => p.id === cur.id) + 1]?.id : order[0]?.id);
  const next = state.participants[nextId];
  return (
    <div className="scr-stage">
      <div className="scr-heading">{cat.name}</div>
      {cur ? (
        <div className="scr-now fade-in" key={cur.id}>
          <div className="scr-label">NOW PERFORMING</div>
          <Photo p={cur} className="big" />
          <div className="scr-big-name">{cur.name}</div>
          <div className="scr-sub">#{cur.number}{fromText(cur) && <> · <From p={cur} /></>}</div>
        </div>
      ) : <div className="scr-center scr-muted">Starting soon</div>}
      {next && <div className="scr-next">UP NEXT: <b>#{next.number} <Flag p={next} />{next.name}</b></div>}
    </div>
  );
}

function LiveBattle({ state, cat }) {
  const br = deriveBracket(cat);
  const m = (cat.live && br.matches[cat.live.matchId]) || nextMatch(br);
  if (!m) return <div className="scr-center scr-muted">{br.champion ? `Champion: ${state.participants[br.champion]?.name}` : 'Battles starting soon'}</div>;
  const attempt = cat.live?.matchId === m.id ? cat.live.attempt || 0 : 0;
  const revealed = cat.live?.matchId === m.id && cat.live.revealed;
  const t = tally(state, cat, m, attempt);
  const A = state.participants[m.a];
  const B = state.participants[m.b];
  const side = (p, id, count) => (
    <div className={`scr-side ${m.winner && m.winner === id ? 'scr-win' : m.winner ? 'scr-lose' : ''}`}>
      <Photo p={p} className="big" />
      <div className="scr-big-name">{p?.name}</div>
      <div className="scr-sub">#{p?.number}{fromText(p) && <> · <From p={p} /></>}</div>
      {revealed && <div className="scr-votes">{count}</div>}
    </div>
  );
  return (
    <div className="scr-stage">
      <div className="scr-heading">{cat.name} · {br.rounds[m.round].name}{attempt ? ' · EXTENSION' : ''}</div>
      <div className="scr-battle fade-in" key={m.id + attempt}>
        {side(A, m.a, t.a)}
        <div className="scr-vs">VS{revealed && t.tie > 0 && <div className="scr-sub">tie {t.tie}</div>}</div>
        {side(B, m.b, t.b)}
      </div>
      {m.winner && revealed && <div className="scr-next scr-winner">{state.participants[m.winner]?.name} ADVANCES</div>}
    </div>
  );
}

function BattleListScreen({ state, cat }) {
  const br = deriveBracket(cat);
  const cur = (cat.live && br.matches[cat.live.matchId]) || nextMatch(br);
  const round = br.rounds[cur ? cur.round : br.rounds.length - 1];
  if (!round) return <div className="scr-center scr-muted">No bracket yet</div>;
  const nm = (id) => (id ? <><Flag p={state.participants[id]} />{state.participants[id]?.name}</> : 'TBD');
  return (
    <div className="scr-ranking">
      <div className="scr-heading">{cat.name} · {round.name}</div>
      <div className={`scr-rows ${round.matches.length > 8 ? 'cols-2' : 'cols-1'}`} style={{ gridTemplateRows: `repeat(${Math.max(round.matches.length > 8 ? Math.ceil(round.matches.length / 2) : round.matches.length, 4)}, 1fr)` }}>
        {round.matches.map((m) => (
          <div key={m.id} className={`scr-row shown ${cur?.id === m.id ? 'winner' : ''}`}>
            <div className="scr-rank">{m.index + 1}</div>
            <div className={`scr-name right ${m.winner && m.winner !== m.a ? 'scr-muted' : ''}`}>{nm(m.a)}</div>
            <div className="scr-sub">VS</div>
            <div className={`scr-name ${m.winner && m.winner !== m.b ? 'scr-muted' : ''}`}>{nm(m.b)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Qualifiers({ state, cat }) {
  const seeds = cat.bracket?.seeds || [];
  if (!seeds.length) return <div className="scr-center scr-muted">Qualifiers coming soon</div>;
  const cols = seeds.length > 8 ? (seeds.length > 16 ? 4 : 2) : 1;
  return (
    <div className="scr-ranking">
      <div className="scr-heading">{cat.name} · Top {seeds.length} Qualifiers</div>
      <div className="scr-rows" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${Math.max(Math.ceil(seeds.length / cols), 4)}, 1fr)`, gridAutoFlow: 'column' }}>
        {seeds.map((id, i) => (
          <div key={id} className="scr-row shown pop" style={{ animationDelay: `${i * 0.06}s` }}>
            <div className="scr-rank">{i + 1}</div>
            <Photo p={state.participants[id]} className="small" />
            <div className="scr-name"><Flag p={state.participants[id]} />{state.participants[id]?.name}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Screen({ state, event }) {
  if (!event) return <div className="screen"><div className="scr-center scr-muted">Waiting for the admin…</div></div>;
  const d = event.display || {};
  const cat = state.categories[d.categoryId];
  const mode = d.mode || 'logo';
  let body;
  if (mode === 'slides') body = <Slides slides={d.slides || []} seconds={d.slideSeconds} />;
  else if (mode === 'ranking' && cat) body = <Ranking state={state} cat={cat} d={d} />;
  else if (mode === 'stage' && cat) body = <Stage state={state} cat={cat} />;
  else if (mode === 'smoke' && cat) body = <SmokeScreen state={state} cat={cat} />;
  else if (mode === 'battle' && cat) body = <LiveBattle state={state} cat={cat} />;
  else if (mode === 'bracket' && cat) body = <div className="scr-ranking"><div className="scr-heading">{cat.name} · Bracket</div><div className="scr-bracket"><BracketTree state={state} cat={cat} big /></div></div>;
  else if (mode === 'battlelist' && cat) body = <BattleListScreen state={state} cat={cat} />;
  else if (mode === 'qualifiers' && cat) body = <Qualifiers state={state} cat={cat} />;
  else if (mode === 'message') body = <div className="scr-center scr-message">{d.message}</div>;
  else body = (
    <div className="scr-center scr-logo">
      {event.logo && <img src={event.logo} alt="" />}
      <div className="scr-title">{event.name}</div>
      {d.message && <div className="scr-sub">{d.message}</div>}
    </div>
  );
  return (
    <div className="screen" style={d.backdrop ? { backgroundImage: `url(${d.backdrop})` } : undefined}>
      {mode !== 'logo' && mode !== 'slides' && event.logo && <img className="scr-corner-logo" src={event.logo} alt="" />}
      {body}
    </div>
  );
}
