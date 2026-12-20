// What the LED screen shows. Pure function of state, so the admin can preview it exactly.
import React, { useEffect, useState } from 'react';
import { showcaseRanking, participantsOf } from '../../../shared/scoring.js';
import { fmt } from '../ui.jsx';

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
                  <div className="scr-name">{r.participant.name}<div className="scr-sub">{r.participant.crew}</div></div>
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
          <div className="scr-sub">#{cur.number}{cur.crew ? ` · ${cur.crew}` : ''}</div>
        </div>
      ) : <div className="scr-center scr-muted">Starting soon</div>}
      {next && <div className="scr-next">UP NEXT: <b>#{next.number} {next.name}</b></div>}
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
