// What the LED screen shows. Pure function of state, so the admin can preview it exactly.
// Look: minimal. The organiser's background is the design; this adds only type, white or black to suit
// the picture. Styles are in ../led.css, the picture check in shared/led.js.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import '@fontsource/barlow-condensed/500';
import '@fontsource/barlow-condensed/600';
import '../led.css';
import { showcaseRanking, stageGroups, stageIds, stageLanes, isAssignedAudition } from '../../../shared/scoring.js';
import { fmt, Flag, From } from '../ui.jsx';
import { fromText } from '../../../shared/countries.js';
import { deriveBracket, deriveSmoke, tally, nextMatch } from '../../../shared/battle.js';
import { ledTheme, readPicture, screenMode } from '../../../shared/led.js';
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

// Shrink one text until it fits its box, so long names are shown in full. A single line that would
// become too small to read breaks into two lines instead.
function fitText(el, lines = 1) {
  el.style.fontSize = '';
  el.classList.remove('two');
  if (!el.clientWidth) return;
  const base = parseFloat(getComputedStyle(el).fontSize);
  const shrink = (max, allowed) => {
    const tooBig = () => el.scrollWidth > el.clientWidth || (allowed > 1 && el.offsetHeight > parseFloat(getComputedStyle(el).lineHeight) * (allowed + 0.2));
    const at = (k) => { el.style.fontSize = `${base * k}px`; return !tooBig(); };
    if (at(max)) return max;
    let lo = 0.2, hi = max;
    for (let n = 0; n < 7; n++) { const mid = (lo + hi) / 2; if (at(mid)) lo = mid; else hi = mid; }
    at(lo);
    return lo;
  };
  if (shrink(1, lines) >= 0.62 || lines > 1) return;
  el.classList.add('two');
  shrink(0.62, 2);
}

// Run a fitting step now, when the box changes size, and once the font has loaded.
function useFitting(ref, box, fit, deps) {
  useLayoutEffect(() => {
    const run = () => ref.current && fit(ref.current);
    run();
    const ro = new ResizeObserver(run);
    ro.observe(box(ref.current));
    let alive = true;
    document.fonts?.ready.then(() => alive && run());
    return () => { alive = false; ro.disconnect(); };
  }, deps);
}

function Fit({ text, lines = 1, className = '', children }) {
  const ref = useRef(null);
  useFitting(ref, (el) => el.parentElement, (el) => fitText(el, lines), [text, lines, className]);
  return <div ref={ref} className={`led-fit ${lines > 1 ? 'multi' : ''} ${className}`}>{children}{text}</div>;
}

// One size for all names in a bracket: the biggest at which they fit. A name too long even at the
// smallest size is shrunk alone, so it doesn't make everybody else small. The final has its own size.
const SMALLEST = 0.72;
function sameSize(board) {
  for (const [area, key] of [['.led-half', '--k'], ['.led-centre', '--kc']]) {
    const names = [...board.querySelectorAll(`${area} .led-slot .led-fit`)];
    const fits = (el) => el.scrollWidth <= el.clientWidth;
    const size = (k) => board.style.setProperty(key, k);
    for (const el of names) { el.style.fontSize = ''; el.classList.remove('two'); }
    size(SMALLEST);
    const long = names.filter((el) => !fits(el));
    const rest = names.filter((el) => !long.includes(el));
    let k = 1;
    for (size(k); k > SMALLEST && !rest.every(fits); size(k)) k = Math.max(SMALLEST, k - 0.04);
    long.forEach((el) => fitText(el));
  }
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

// 7 to Smoke only: the showcase screen shows nobody but the performer.
const Next = ({ people }) => (
  <div className="led-sheet led-next"><span>Up next</span>{people.map((p) => <Fit key={p.id} text={p.name}><Flag p={p} /></Fit>)}</div>
);

// ---------- now performing: showcase and battle audition ----------

// Several dancers at once, each in front of their own judge, with that judge's next dancers below.
function Together({ lanes, state }) {
  const judge = (j) => state.judges[j]?.name || '';
  const photos = lanes.some((l) => l.now?.photo) ? 'photos' : ''; // also on the text, so it is fitted again when a photo arrives
  return (
    <div className={`led-together ${photos}`} style={{ '--n': lanes.length }} key={lanes[0]?.now?.id}>
      {lanes.map(({ judgeId: j, now: p, next: queue }) => (
        <div key={j || 'none'} className="led-sheet">
          {j && <Fit className={`led-tag ${photos}`} text={/^judge\b/i.test(judge(j)) ? judge(j) : `Judge ${judge(j)}`} />}
          {p && <><Photo p={p} /><Fit className={`led-name ${photos}`} text={p.name} lines={2} /><Fit className={`led-origin ${photos}`} text={['#' + p.number, fromText(p)].filter(Boolean).join('  ')} /></>}
          {queue.length > 0 && (
            <div className="led-queue">
              <span>Up next</span>
              {queue.map((x) => <div key={x.id}><b>#{x.number}</b><Fit text={x.name} /></div>)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Stage({ state, cat, logo }) {
  const groups = stageGroups(state, cat);
  const now = stageIds(cat).map((id) => state.participants[id]).filter(Boolean);
  const at = groups.findIndex((g) => g.some((p) => now.includes(p)));
  const lanes = stageLanes(state, cat);
  const next = lanes[0]?.next || [];
  const together = isAssignedAudition(cat);
  const audition = cat.type === 'battle';
  const place = at >= 0 ? `${together ? 'Round ' : ''}${at + 1} of ${groups.length}` : null;
  return (
    <div className="led">
      <Head title={cat.name} sub={[audition && 'Audition', place || (together && 'Starting soon')].filter(Boolean).join(' · ')} logo={logo} />
      {together ? <Together lanes={lanes} state={state} />
        : now.length ? <One p={now[0]} tag="On stage" /> : <Poster title="Starting soon" />}
      {!together && audition && next.length > 0 && (
        <div className="led-sheet led-line">
          <span>Up next</span>
          {next.map((p) => <div key={p.id}><b>#{p.number}</b><Fit text={p.name}><Flag p={p} /></Fit></div>)}
        </div>
      )}
    </div>
  );
}

// ---------- showcase results ----------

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

// ---------- two dancers ----------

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

// Two dancers facing off.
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

// ---------- battle ----------

// The two dancers of the live battle, big. Vote counts show once the admin reveals them.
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

// The whole bracket, for any size: drawn from both sides towards the champion in the middle.
// The live battle is outlined; its vote counts show beside the names once the admin reveals them.
function BracketBoard({ state, cat, logo }) {
  const br = deriveBracket(cat);
  const board = useRef(null);
  const names = br.rounds.flatMap((r) => r.matches.flatMap((m) => [m.a, m.b, m.winner])).map((id) => state.participants[id]?.name).join('|');
  useFitting(board, (el) => el || document.body, sameSize, [cat.id, names, cat.live?.matchId, cat.live?.revealed]);
  if (!br.rounds.length) return <div className="led"><Head title={cat.name} logo={logo} /><Poster title="Bracket coming soon" /></div>;
  const side = br.rounds.slice(0, -1);
  const final = br.rounds[br.rounds.length - 1].matches[0];
  const live = cat.live && br.matches[cat.live.matchId];
  const votes = live && cat.live.revealed ? tally(state, cat, live, cat.live.attempt || 0) : null;
  const slot = (m, id, k) => {
    const p = state.participants[id];
    const count = votes && m === live ? votes[k] : null;
    return <div key={k} className={`led-slot ${m.winner ? (m.winner === id ? 'win' : 'lose') : ''}`}>{p && <><Flag p={p} /><div className="led-fit">{p.name}</div></>}{p && count !== null && <b>{count}</b>}</div>;
  };
  const match = (m) => <div key={m.id} className={`led-match ${m === live ? 'now' : ''}`}>{slot(m, m.a, 'a')}{slot(m, m.b, 'b')}</div>;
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
      <div ref={board} className={`led-sheet led-bracket ${!side.length ? 'only' : most === 1 ? 'small' : most > 4 ? 'big' : ''}`} style={{ '--most': most }}>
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
  const tag = (id, holder) => (sm.points[id] === sm.target - 1 ? 'Match point' : !m.holds ? null : holder ? 'Winner stays' : 'Challenger');
  const line = sm.queue.slice(2);
  return (
    <div className="led led-smoke">
      <Head title={cat.name} sub={`First to ${sm.target}`} logo={logo}><Clock timer={cat.smoke?.timer} /></Head>
      <div className="led-split">
        <Duel id={m.id + (live?.attempt || 0)} a={P(m.a)} b={P(m.b)} t={tally(state, cat, m, live?.attempt || 0)} revealed={live?.revealed} extension={live?.attempt > 0}
          tagA={tag(m.a, true)} tagB={tag(m.b, false)} />
        <div className="led-sheet led-board" style={{ '--rows': Math.max(sm.standings.length, 6) }}>
          {sm.standings.map((x, i) => (
            <div key={x.id} className={`led-row ${x.out ? 'sealed' : ''} ${x.id === m.a || x.id === m.b ? 'now' : ''} ${i === sm.standings.length - 1 ? 'last' : ''}`}>
              <b>{x.points}</b>
              <Fit text={P(x.id)?.name}><Flag p={P(x.id)} /></Fit>
              {x.out ? <span className="led-out">Out</span> : <Dots n={x.points} of={sm.target} />}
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

const BY_MODE = { ranking: Ranking, stage: Stage, audition: Stage, smoke: Smoke, battle: LiveBattle, bracket: BracketBoard };

export default function Screen({ state, event }) {
  const d = event?.display || {};
  const cat = state?.categories[d.categoryId]; // no state yet while the page is loading
  const mode = screenMode(d.mode, cat);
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
