// What the LED screen shows. Pure function of state, so the admin can preview it exactly.
// Look: minimal. The organiser's background is the design; this adds only type, white or black to suit
// the picture. Styles are in ../led.css, the picture check in shared/led.js.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import '@fontsource/barlow-condensed/500';
import '@fontsource/barlow-condensed/600';
import '../led.css';
import { showcaseRanking, participantsOf } from '../../../shared/scoring.js';
import { fmt, Flag, From } from '../ui.jsx';
import { fromText } from '../../../shared/countries.js';
import { deriveBracket, deriveSmoke, tally, nextMatch } from '../../../shared/battle.js';
import { ledTheme, readPicture } from '../../../shared/led.js';
import { useTimer, clock } from './Smoke.jsx';

// ---------- building blocks ----------

// Which text colour and softening suit this picture. Null until it has loaded.
export function usePicture(url) {
  const [read, setRead] = useState({});
  useEffect(() => {
    if (!url) return;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      const [w, h] = [96, 54];
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#101114'; // see-through pictures sit on the plain dark screen
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      try { if (alive) setRead({ url, ...readPicture(ctx.getImageData(0, 0, w, h).data) }); } catch { /* keep the default look */ }
    };
    img.src = url;
    return () => { alive = false; };
  }, [url]);
  return read.url === url ? read : null;
}

// Text that shrinks until it fits its box, so long names are shown in full. A single line that would
// become too small to read breaks into two lines instead.
function Fit({ text, lines = 1, className = '', children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const shrink = (base, max, allowed) => {
      const tooBig = () => el.scrollWidth > el.clientWidth || (allowed > 1 && el.offsetHeight > parseFloat(getComputedStyle(el).lineHeight) * (allowed + 0.2));
      const at = (k) => { el.style.fontSize = `${base * k}px`; return !tooBig(); };
      if (at(max)) return max;
      let lo = 0.2, hi = max;
      for (let n = 0; n < 7; n++) { const mid = (lo + hi) / 2; if (at(mid)) lo = mid; else hi = mid; }
      at(lo);
      return lo;
    };
    const fit = () => {
      el.style.fontSize = '';
      el.classList.remove('two');
      if (!el.clientWidth) return;
      const base = parseFloat(getComputedStyle(el).fontSize);
      if (shrink(base, 1, lines) >= 0.62 || lines > 1) return;
      el.classList.add('two');
      shrink(base, 0.62, 2);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el.parentElement);
    let alive = true;
    document.fonts?.ready.then(() => alive && fit());
    return () => { alive = false; ro.disconnect(); };
  }, [text, lines, className]);
  return <div ref={ref} className={`led-fit ${lines > 1 ? 'multi' : ''} ${className}`}>{children}{text}</div>;
}

function Head({ title, sub, logo, children }) {
  return (
    <header className="led-sheet led-head">
      <div className="led-cat">{title}</div>
      {sub && <div className="led-round">{sub}</div>}
      <span className="led-gap" />
      {children}
      {logo && <img className="led-logo" src={logo} alt="" />}
    </header>
  );
}

const Photo = ({ p }) => (p?.photo ? <img className="led-photo" src={p.photo} alt="" /> : null);

const Line = ({ p, number = true }) => (
  <div className="led-from">{number && <span>#{p?.number}</span>}{fromText(p) && <span><From p={p} /></span>}</div>
);

const Dots = ({ n, of }) => <span className="led-dots">{Array.from({ length: of }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</span>;

// One big statement: welcome, custom message, "starting soon".
function Poster({ logo, title, sub }) {
  return (
    <div className="led-poster">
      {logo && <img src={logo} alt="" />}
      {(title || sub) && (
        <div className="led-sheet led-poster-text">
          {title && <Fit className="led-xl" text={title} lines={3} />}
          {sub && <div className="led-poster-sub">{sub}</div>}
        </div>
      )}
    </div>
  );
}

// One dancer, big: on stage, the newest result, the champion.
function One({ p, tag, number, children }) {
  return (
    <div className="led-one" key={p?.id}>
      <Photo p={p} />
      <div className="led-sheet led-one-text">
        {tag && <div className="led-tag">{tag}</div>}
        <Fit className="led-xl" text={p?.name} lines={2} />
        <Line p={p} number={number} />
        {children}
      </div>
    </div>
  );
}

function Champion({ title, p, line, logo }) {
  return (
    <div className="led">
      <Head title={title} logo={logo} />
      <One p={p} tag="Champion" number={false}>{line && <div className="led-from">{line}</div>}</One>
    </div>
  );
}

const Next = ({ people }) => (
  <div className="led-sheet led-next"><span>Up next</span>{people.map((p) => <Fit key={p.id} text={p.name}><Flag p={p} /></Fit>)}</div>
);

// ---------- showcase ----------

function Stage({ state, cat, logo }) {
  const order = participantsOf(state, cat.id);
  const cur = state.participants[cat.stage?.currentId];
  const at = cur ? order.findIndex((p) => p.id === cur.id) : -1;
  const next = state.participants[cat.stage?.nextId ?? order[at + 1]?.id];
  return (
    <div className="led">
      <Head title={cat.name} sub={cur && at >= 0 ? `${at + 1} of ${order.length}` : null} logo={logo} />
      {cur ? <One p={cur} tag="On stage" /> : <Poster title="Starting soon" />}
      {next && <Next people={[next]} />}
    </div>
  );
}

function Ranking({ state, cat, d, logo }) {
  const rows = showcaseRanking(state, cat.id);
  const top = Math.min(Number(d.top) || rows.length, rows.length);
  const shown = rows.slice(0, top);
  const reveal = Math.min(d.revealCount ?? top, top);
  const first = top - reveal; // rows at index >= this are visible
  const hero = reveal > 0 ? shown[first] : null; // the newest one revealed
  const showScores = d.showScores !== false;
  const cols = shown.length > 12 ? 2 : 1;
  const perCol = Math.max(Math.ceil(shown.length / cols), 4);
  const place = hero && (hero.rank === 1 ? (hero.tie ? 'Joint first' : 'Winner') : `Place ${hero.rank}`);
  return (
    <div className="led">
      <Head title={cat.name} sub={Number(d.top) ? `Top ${top}` : 'Results'} logo={logo} />
      <div className="led-split">
        {hero ? (
          <One key={hero.participant.id} p={hero.participant} tag={place} number={false}>{showScores && <div className="led-score">{fmt(hero.total)}</div>}</One>
        ) : <Poster title="The results" sub={top ? `From ${top} to 1` : null} />}
        <div className="led-sheet led-list" style={{ '--rows': perCol, gridTemplateRows: `repeat(${perCol}, 1fr)`, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {shown.map((r, i) => (
            <div key={r.participant.id} className={`led-row ${i < first ? 'sealed' : ''} ${i === first ? 'now' : ''} ${(i + 1) % perCol === 0 || i === shown.length - 1 ? 'last' : ''}`}>
              <b>{r.rank}</b>
              {i >= first && <><Fit text={r.participant.name}><Flag p={r.participant} /></Fit>{showScores && <em>{fmt(r.total)}</em>}</>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------- battle ----------

function Corner({ side, p, state: phase, tag, votes }) {
  return (
    <div className={`led-corner ${side} ${phase || ''} ${p?.photo ? 'has-photo' : ''}`}>
      <Photo p={p} />
      {tag !== undefined && <div className="led-tag">{tag || '\u00a0'}</div>}
      <Fit className="led-name" text={p?.name} lines={2} />
      <Line p={p} />
      {votes && <div className="led-votes"><b>{votes.n}</b><Dots {...votes} /></div>}
    </div>
  );
}

// Two dancers facing off, shared by battles and 7 to Smoke.
function Duel({ id, a, b, winner, t, revealed, extension, tagA, tagB }) {
  const phase = (pid) => (winner ? (winner === pid ? 'win' : 'lose') : '');
  const label = (own, other) => (own || other ? own || '' : undefined); // an empty label keeps both names level
  const v = (n) => (revealed ? { n, of: t.total } : null);
  return (
    <div className="led-sheet led-duel" key={id}>
      <Corner side="a" p={a} state={phase(a?.id)} tag={label(tagA, tagB)} votes={v(t.a)} />
      <div className="led-vs">
        <span>vs</span>
        {!winner && extension && <span>Extension</span>}
        {!winner && revealed && t.tie > 0 && <span>{t.tie} tie</span>}
      </div>
      <Corner side="b" p={b} state={phase(b?.id)} tag={label(tagB, tagA)} votes={v(t.b)} />
    </div>
  );
}

function LiveBattle({ state, cat, logo }) {
  const br = deriveBracket(cat);
  const m = (cat.live && br.matches[cat.live.matchId]) || nextMatch(br);
  if (!m) {
    if (br.champion) return <Champion title={cat.name} p={state.participants[br.champion]} logo={logo} />;
    return <div className="led"><Head title={cat.name} logo={logo} /><Poster title="Battles start soon" /></div>;
  }
  const live = cat.live?.matchId === m.id ? cat.live : null;
  const attempt = live?.attempt || 0;
  const round = br.rounds[m.round];
  const isFinal = round.matches.length === 1;
  const tag = (id) => (m.winner === id ? (isFinal ? 'Champion' : 'Advances') : null);
  return (
    <div className="led">
      <Head title={cat.name} sub={isFinal ? round.name : `${round.name} · Battle ${m.index + 1}`} logo={logo} />
      <Duel id={m.id + attempt} a={state.participants[m.a]} b={state.participants[m.b]} winner={m.winner}
        t={tally(state, cat, m, attempt)} revealed={live?.revealed} extension={attempt > 0} tagA={tag(m.a)} tagB={tag(m.b)} />
    </div>
  );
}

// Line-up: every pairing of the current round.
function FightCard({ state, cat, logo }) {
  const br = deriveBracket(cat);
  const cur = (cat.live && br.matches[cat.live.matchId]) || nextMatch(br);
  const round = br.rounds[cur ? cur.round : br.rounds.length - 1];
  if (!round) return <div className="led"><Head title={cat.name} logo={logo} /><Poster title="Line-up coming soon" /></div>;
  const cols = round.matches.length > 8 ? 2 : 1;
  const perCol = Math.max(Math.ceil(round.matches.length / cols), 2);
  const who = (m, k) => {
    const p = state.participants[m[k]];
    return <div className={`led-card-side ${k} ${m.winner ? (m.winner === m[k] ? 'win' : 'lose') : ''}`}><Fit text={p?.name || 'To be decided'}><Flag p={p} /></Fit></div>;
  };
  return (
    <div className="led">
      <Head title={cat.name} sub={round.name} logo={logo} />
      <div className="led-sheet led-card" style={{ '--rows': perCol, '--cols': cols, gridTemplateRows: `repeat(${perCol}, 1fr)`, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {round.matches.map((m, i) => (
          <div key={m.id} className={`led-card-row ${cur?.id === m.id ? 'now' : ''} ${(i + 1) % perCol === 0 || i === round.matches.length - 1 ? 'last' : ''}`}>
            {who(m, 'a')}<span>{m.index + 1}</span>{who(m, 'b')}
          </div>
        ))}
      </div>
    </div>
  );
}

// Bracket drawn from both sides towards the champion in the middle.
function BracketBoard({ state, cat, logo }) {
  const br = deriveBracket(cat);
  if (!br.rounds.length) return <div className="led"><Head title={cat.name} logo={logo} /><Poster title="Bracket coming soon" /></div>;
  const side = br.rounds.slice(0, -1);
  const final = br.rounds[br.rounds.length - 1].matches[0];
  const slot = (m, id, k) => {
    const p = state.participants[id];
    return <div key={k} className={`led-slot ${m.winner ? (m.winner === id ? 'win' : 'lose') : ''}`}>{p && <Fit text={p.name}><Flag p={p} /></Fit>}</div>;
  };
  const match = (m) => <div key={m.id} className={`led-match ${cat.live?.matchId === m.id ? 'now' : ''}`}>{slot(m, m.a, 'a')}{slot(m, m.b, 'b')}</div>;
  const column = (r, right) => {
    const half = r.matches.length / 2;
    const list = right ? r.matches.slice(half) : r.matches.slice(0, half);
    const pairs = [];
    for (let i = 0; i < list.length; i += 2) pairs.push(list.slice(i, i + 2));
    return (
      <div key={r.index} className={`led-col ${r.index ? 'later' : ''}`}>
        <div className="led-col-name">{r.name}</div>
        <div className="led-col-body">{pairs.map((p) => <div key={p[0].id} className={`led-pair ${p.length === 1 ? 'one' : ''}`}>{p.map((m) => <div key={m.id} className="led-match-box">{match(m)}</div>)}</div>)}</div>
      </div>
    );
  };
  const champ = state.participants[br.champion];
  const most = side.length ? side[0].matches.length / 2 : 1;
  return (
    <div className="led">
      <Head title={cat.name} sub="Bracket" logo={logo} />
      <div className="led-sheet led-bracket" style={{ '--most': most }}>
        <div className="led-half left">{side.map((r) => column(r, false))}</div>
        <div className="led-centre">
          {champ && <div className="led-crown"><span>Champion</span><Fit text={champ.name} lines={2} /></div>}
          <div className="led-col-name">Final</div>
          {match(final)}
        </div>
        <div className="led-half right">{[...side].reverse().map((r) => column(r, true))}</div>
      </div>
    </div>
  );
}

function Qualifiers({ state, cat, logo }) {
  const seeds = cat.bracket?.seeds || [];
  if (!seeds.length) return <div className="led"><Head title={cat.name} logo={logo} /><Poster title="Qualifiers coming soon" /></div>;
  const cols = seeds.length <= 4 ? (seeds.some((id) => state.participants[id]?.photo) ? 4 : 2) : seeds.length <= 16 ? 4 : 8;
  return (
    <div className="led">
      <Head title={cat.name} sub={`Top ${seeds.length}`} logo={logo} />
      <div className="led-sheet led-seeds" style={{ '--cols': cols, '--rows': Math.ceil(seeds.length / cols) }}>
        {seeds.map((id, i) => {
          const p = state.participants[id];
          return (
            <div key={id} className={`led-seed ${p?.photo ? 'has-photo' : ''}`}>
              <Photo p={p} />
              <div><b>{i + 1}</b><Fit text={p?.name}><Flag p={p} /></Fit></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- 7 to Smoke ----------

function Clock({ timer }) {
  const left = useTimer(timer);
  if (left === null) return null;
  return <div className={`led-clock ${left > 0 && left < 60000 ? 'low' : ''}`}>{left === 0 ? "Time's up" : clock(left)}</div>;
}

function Smoke({ state, cat, logo }) {
  const sm = deriveSmoke(cat);
  const P = (id) => state.participants[id];
  if (!sm.started) return <div className="led"><Head title={cat.name} logo={logo} /><Poster title={`First to ${sm.target}`} sub="Starting soon" /></div>;
  if (sm.champion) return <Champion title={cat.name} p={P(sm.champion)} line={`${sm.points[sm.champion]} points`} logo={logo} />;

  const m = sm.current;
  const live = cat.live?.matchId === m.id ? cat.live : null;
  const tag = (id, holder) => (sm.points[id] === sm.target - 1 ? 'Match point' : m.index === 0 ? null : holder ? 'Winner stays' : 'Challenger');
  const line = sm.queue.slice(2);
  return (
    <div className="led led-smoke">
      <Head title={cat.name} sub={`First to ${sm.target}`} logo={logo}><Clock timer={cat.smoke?.timer} /></Head>
      <div className="led-split">
        <Duel id={m.id + (live?.attempt || 0)} a={P(m.a)} b={P(m.b)} t={tally(state, cat, m, live?.attempt || 0)} revealed={live?.revealed} extension={live?.attempt > 0}
          tagA={tag(m.a, true)} tagB={tag(m.b, false)} />
        <div className="led-sheet led-board" style={{ '--rows': Math.max(sm.standings.length, 6) }}>
          {sm.standings.map((x, i) => (
            <div key={x.id} className={`led-row ${x.id === m.a || x.id === m.b ? 'now' : ''} ${i === sm.standings.length - 1 ? 'last' : ''}`}>
              <b>{x.points}</b>
              <Fit text={P(x.id)?.name}><Flag p={P(x.id)} /></Fit>
              <Dots n={x.points} of={sm.target} />
            </div>
          ))}
        </div>
      </div>
      {line.length > 0 && <Next people={line.slice(0, 4).map(P).filter(Boolean)} />}
    </div>
  );
}

// ---------- the screen ----------

function Slides({ slides, seconds }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (slides.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % slides.length), (seconds || 8) * 1000);
    return () => clearInterval(t);
  }, [slides.length, seconds]);
  if (!slides.length) return <div className="led"><Poster title="No sponsor slides uploaded" /></div>;
  return <img key={slides[i % slides.length]} className="led-slide" src={slides[i % slides.length]} alt="" />;
}

const BY_MODE = { ranking: Ranking, stage: Stage, smoke: Smoke, battle: LiveBattle, bracket: BracketBoard, battlelist: FightCard, qualifiers: Qualifiers };

export default function Screen({ state, event }) {
  const d = event?.display || {};
  const cat = state?.categories[d.categoryId]; // no state yet while the page is loading
  const mode = d.mode || 'logo';
  const View = cat && BY_MODE[mode];
  const catId = View ? cat.id : null;
  const { backdrop, dim, vars } = ledTheme(d, catId, usePicture(ledTheme(d, catId).backdrop));
  if (!event) return <div className="screen plain" style={vars}><div className="led"><Poster title="Waiting for the admin" /></div></div>;
  return (
    <div className={`screen ${backdrop ? '' : 'plain'}`} style={vars}>
      {backdrop && <><img className="led-bg" src={backdrop} alt="" /><div className="led-dim" style={{ opacity: dim / 100 }} /></>}
      {mode === 'slides' ? <Slides slides={d.slides || []} seconds={d.slideSeconds} />
        : View ? <View key={cat.id + mode} state={state} cat={cat} d={d} logo={event.logo} />
        : mode === 'message' ? <div className="led"><Poster title={d.message} /></div>
        : <div className="led"><Poster logo={event.logo} title={event.name} sub={d.message} /></div>}
    </div>
  );
}
