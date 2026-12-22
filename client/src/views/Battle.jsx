// Battle views shared by Admin (canEdit) and Monitor (read-only).
import React, { useState } from 'react';
import { newId } from '../../../shared/model.js';
import { showcaseRanking, isAssignedAudition, pickQualifiers } from '../../../shared/scoring.js';
import { deriveBracket, nextMatch, tally, bracketSlots, standardOrder, MAX_EXTENSIONS } from '../../../shared/battle.js';
import { Who, Flag, Avatar, fmt, Empty, Tabs, downloadFile, csv, useStored } from '../ui.jsx';
import { ScoringGrid, Results } from './Showcase.jsx';

const SIZES = [2, 4, 8, 16, 32, 64];
const name = (state, id) => (id ? `#${state.participants[id]?.number} ${state.participants[id]?.name}` : 'TBD');

export function BattleScoring({ state, catId, canEdit, dispatch }) {
  const [sub, setSub] = useStored(`battle.sub.${canEdit ? 'a' : 'm'}`, 'audition');
  return (
    <div className="stack">
      <Tabs value={sub} onChange={setSub} tabs={[['audition', '1. Audition scores'], ['qualify', '2. Qualifiers & bracket'], ['run', '3. Run battles']]} />
      {sub === 'audition' && <ScoringGrid state={state} catId={catId} canEdit={canEdit} dispatch={dispatch} />}
      {sub === 'qualify' && <Qualify state={state} cat={state.categories[catId]} canEdit={canEdit} dispatch={dispatch} />}
      {sub === 'run' && <RunBattles state={state} cat={state.categories[catId]} canEdit={canEdit} dispatch={dispatch} />}
    </div>
  );
}

export function BattleResults({ state, catId, canEdit, dispatch }) {
  const cat = state.categories[catId];
  const [sub, setSub] = useStored('battle.res', 'bracket');
  return (
    <div className="stack">
      <Tabs value={sub} onChange={setSub} tabs={[['bracket', 'Bracket'], ['list', 'Battle list'], ['audition', 'Audition ranking']]} />
      {sub === 'bracket' && <><BracketExports state={state} cat={cat} /><BracketTree state={state} cat={cat} /></>}
      {sub === 'list' && <><BracketExports state={state} cat={cat} /><BattleList state={state} cat={cat} /></>}
      {sub === 'audition' && <Results state={state} catId={catId} canEdit={canEdit} dispatch={dispatch} />}
    </div>
  );
}

// ---------------- Qualify & build bracket ----------------
function Qualify({ state, cat, canEdit, dispatch }) {
  const rows = showcaseRanking(state, cat.id);
  const byId = Object.fromEntries(rows.map((r) => [r.participant.id, r]));
  const built = cat.bracket;
  const [size, setSize] = useState(built?.size || SIZES.filter((s) => s <= rows.length).pop() || 2);
  const [pairing, setPairing] = useState(built?.pairing || 'standard');
  const [seeds, setSeeds] = useState(built?.seeds || []);
  const [open, setOpen] = useState(null); // dancers auto-pick could not separate: { contenders, spots }
  const assigned = isAssignedAudition(cat);

  if (!rows.length) return <Empty>Add dancers in Setup first.</Empty>;

  const toggle = (id) => setSeeds(seeds.includes(id) ? seeds.filter((x) => x !== id) : [...seeds, id]);
  const move = (i, d) => {
    const s = [...seeds];
    const j = i + d;
    if (j < 0 || j >= s.length) return;
    [s[i], s[j]] = [s[j], s[i]];
    setSeeds(s);
  };
  const sortByScore = () => setSeeds([...seeds].sort((a, b) => (byId[b]?.total ?? 0) - (byId[a]?.total ?? 0)));
  const preview = seeds.length === size ? bracketSlots({ seeds, pairing }) : [];
  const changed = JSON.stringify(built?.seeds) !== JSON.stringify(seeds) || built?.pairing !== pairing;
  const hasResults = Object.keys(cat.results || {}).length > 0;

  function auto() {
    const r = pickQualifiers(rows, cat, size);
    setSeeds(r.picked);
    setOpen(r.contenders.length ? { contenders: r.contenders, size } : null);
  }
  function removeBracket() {
    if (!confirm('Remove the bracket? All battle results and votes in it will be cleared. Audition scores stay.')) return;
    dispatch('entity.patch', { coll: 'categories', id: cat.id, patch: { bracket: null, results: {}, live: null } });
  }
  function build() {
    if (built && hasResults && !confirm('Rebuild the bracket? All battle results and votes so far will be cleared.')) return;
    dispatch('entity.patch', { coll: 'categories', id: cat.id, patch: { bracket: { id: newId('bk'), size, pairing, seeds }, results: {}, live: null } });
  }

  if (!canEdit) {
    if (!built) return <Empty>The admin has not built the bracket yet.</Empty>;
    return (
      <div className="card stack">
        <h2>Top {built.size} qualifiers</h2>
        {built.seeds.map((id, i) => <div key={id} className="row gap"><b className="seed">{i + 1}</b><Who p={state.participants[id]} size={32} /><span className="muted">{fmt(byId[id]?.total)}</span></div>)}
      </div>
    );
  }

  const groups = assigned ? (cat.judgeIds || []).map((j) => [state.judges[j]?.name || '?', rows.filter((r) => r.group === j)]) : [['', rows]];
  const unassigned = assigned ? rows.filter((r) => !r.group) : [];
  if (unassigned.length) groups.push(['No judge assigned', unassigned]);

  return (
    <div className="qualify-grid">
      <section className="card stack">
        <div className="row wrap gap">
          <label>Bracket size
            <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
              {SIZES.map((s) => <option key={s} value={s} disabled={s > rows.length}>{s === 2 ? 'Final only (2)' : `Top ${s}`}</option>)}
            </select>
          </label>
          <button className="btn" onClick={auto}>Auto-pick top {size}{assigned ? ' (best of each judge)' : ''}</button>
          <button className="btn" onClick={() => { setSeeds([]); setOpen(null); }}>Clear</button>
        </div>
        {open && open.size === size && seeds.length < size && (
          <div className="stat warn">⚠ {open.contenders.map((id) => name(state, id)).join(', ')} can't be separated by score, and {size - seeds.length === 1 ? 'only 1 place is' : `only ${size - seeds.length} places are`} left. Tick who advances, or let them battle it out first.</div>
        )}
        <p className="muted small">Tick the dancers who advance. Audition scores are a guide; you decide.</p>
        {groups.map(([label, list]) => (
          <div key={label} className="stack">
            {label && <h3>{label}</h3>}
            {list.map((r) => (
              <label key={r.participant.id} className={`row gap pick ${seeds.includes(r.participant.id) ? 'picked' : ''} ${open?.contenders.includes(r.participant.id) && seeds.length < size ? 'contender' : ''}`}>
                <input type="checkbox" checked={seeds.includes(r.participant.id)} onChange={() => toggle(r.participant.id)} />
                <span className="muted rank-sm">{assigned ? list.indexOf(r) + 1 : r.rank}.</span>
                <Who p={r.participant} size={28} />
                <span className="grow" />
                <b>{fmt(r.total)}</b>{!r.complete && <span className="muted small">incomplete</span>}
              </label>
            ))}
          </div>
        ))}
      </section>

      <section className="card stack">
        <div className="row between">
          <h2>Seeds <span className={seeds.length === size ? 'ok-text' : 'warn'}>{seeds.length}/{size}</span></h2>
          <button className="btn small" onClick={sortByScore}>Sort by audition score</button>
        </div>
        {seeds.map((id, i) => (
          <div key={id} className="row gap">
            <div className="order-btns">
              <button className="btn tiny" disabled={i === 0} onClick={() => move(i, -1)}>▲</button>
              <button className="btn tiny" disabled={i === seeds.length - 1} onClick={() => move(i, 1)}>▼</button>
            </div>
            <b className="seed">{i + 1}</b><Who p={state.participants[id]} size={28} />
            <span className="grow" />
            <button className="btn tiny" onClick={() => toggle(id)}>✕</button>
          </div>
        ))}
        <label>Pairing
          <select value={pairing} onChange={(e) => setPairing(e.target.value)}>
            <option value="standard">Standard: 1 vs {size}, 2 vs {size - 1}… (top seeds meet last)</option>
            <option value="listed">As listed: 1 vs 2, 3 vs 4… (arrange manually)</option>
          </select>
        </label>
        {preview.length > 0 && (
          <div className="stack">
            <h3>First round preview</h3>
            {Array.from({ length: preview.length / 2 }, (_, i) => (
              <div key={i} className="pair small">
                <span>{name(state, preview[2 * i])}</span><span className="vs">vs</span><span>{name(state, preview[2 * i + 1])}</span>
              </div>
            ))}
          </div>
        )}
        <button className="btn primary big" disabled={seeds.length !== size || (built && !changed)} onClick={build}>
          {built ? (changed ? 'Rebuild bracket' : 'Bracket built ✓') : `Build Top ${size} bracket`}
        </button>
        {built && <button className="btn small danger" onClick={removeBracket}>Remove bracket</button>}
        {seeds.length !== size && <div className="warn small">Pick exactly {size} dancers ({seeds.length} picked).</div>}
      </section>
    </div>
  );
}

// ---------------- Run battles ----------------
function RunBattles({ state, cat, canEdit, dispatch }) {
  const br = deriveBracket(cat);
  if (!br.rounds.length) return <Empty>Build the bracket in "Qualifiers & bracket" first.</Empty>;
  const live = cat.live;
  const liveMatch = live && br.matches[live.matchId];

  const goLive = (m) => dispatch('battle.live', { categoryId: cat.id, live: { matchId: m.id, attempt: 0, open: true, revealed: false } });

  return (
    <div className="run-grid">
      <section className="card stack">
        {br.champion && <div className="champion">🏆 Champion: <b>{name(state, br.champion)}</b></div>}
        {br.rounds.map((r) => (
          <div key={r.index} className="stack">
            <h3>{r.name}</h3>
            {r.matches.map((m) => {
              const isLive = live?.matchId === m.id;
              return (
                <button key={m.id} disabled={!canEdit || !m.a || !m.b} onClick={() => goLive(m)}
                  className={`match-item ${isLive ? 'live' : ''} ${m.winner ? 'decided' : ''}`}>
                  <span className={m.winner && m.winner === m.a ? 'win' : m.winner ? 'lose' : ''}>{name(state, m.a)}</span>
                  <span className="vs">vs</span>
                  <span className={m.winner && m.winner === m.b ? 'win' : m.winner ? 'lose' : ''}>{name(state, m.b)}</span>
                  {isLive && <span className="badge live">LIVE</span>}
                </button>
              );
            })}
          </div>
        ))}
      </section>
      <section className="card stack">
        {liveMatch ? <LivePanel state={state} cat={cat} m={liveMatch} br={br} canEdit={canEdit} dispatch={dispatch} />
          : <div className="stack">
              <Empty>No battle is live.</Empty>
              {canEdit && nextMatch(br) && <button className="btn primary big" onClick={() => goLive(nextMatch(br))}>Start next battle: {name(state, nextMatch(br).a)} vs {name(state, nextMatch(br).b)}</button>}
            </div>}
      </section>
    </div>
  );
}

function LivePanel({ state, cat, m, br, canEdit, dispatch }) {
  const live = cat.live;
  const attempt = live.attempt || 0;
  const t = tally(state, cat, m, attempt);
  const setLive = (patch) => dispatch('battle.live', { categoryId: cat.id, live: patch });
  const vote = (judgeId, choice) => dispatch('battle.vote', { categoryId: cat.id, matchId: m.id, attempt, judgeId, choice });
  const decide = (winner, method) => {
    if (dispatch('battle.result', { categoryId: cat.id, matchId: m.id, winner, method })) return;
    setLive({ open: false, revealed: true });
  };
  const winnerId = t.outcome === 'a' ? m.a : t.outcome === 'b' ? m.b : null;
  const canExtend = attempt < MAX_EXTENSIONS;
  const round = br.rounds[m.round];

  function next() {
    const after = deriveBracket({ ...cat, results: { ...cat.results } });
    const n = nextMatch(after);
    if (n) setLive({ matchId: n.id, attempt: 0, open: true, revealed: false });
    else dispatch('battle.live', { categoryId: cat.id, live: null });
  }

  return (
    <div className="stack">
      <div className="row between">
        <h2>{round.name} · Battle {m.index + 1}</h2>
        <span className={`badge ${attempt ? 'warn' : 'live'}`}>{attempt ? 'EXTENSION' : 'MAIN ROUND'}</span>
      </div>
      <div className="vs-big">
        <div className={`side ${m.winner && m.winner === m.a ? 'win' : ''}`}><Avatar p={state.participants[m.a]} size={72} /><b><Flag p={state.participants[m.a]} />{name(state, m.a)}</b><span className="count">{t.a}</span></div>
        <div className="vs">VS<div className="muted small">tie {t.tie}</div></div>
        <div className={`side ${m.winner && m.winner === m.b ? 'win' : ''}`}><Avatar p={state.participants[m.b]} size={72} /><b><Flag p={state.participants[m.b]} />{name(state, m.b)}</b><span className="count">{t.b}</span></div>
      </div>

      <VoteTable state={state} cat={cat} m={m} t={t} canEdit={canEdit} vote={vote} />

      <div className="stat">
        {m.winner ? <>Winner: <b>{name(state, m.winner)}</b> {m.method === 'admin' ? '(admin decision)' : ''}</>
          : !t.allIn ? `Waiting for ${t.total - t.cast} vote${t.total - t.cast === 1 ? '' : 's'}`
          : t.outcome === 'tie' ? (canExtend ? 'TIE → extension round' : 'Still tied after extension → admin decides')
          : <>Majority: <b>{name(state, winnerId)}</b></>}
      </div>

      {canEdit && (
        <div className="stack">
          <div className="row wrap gap">
            <button className="btn" onClick={() => setLive({ open: !live.open })}>{live.open ? 'Close voting' : 'Reopen voting'}</button>
            <button className={`btn ${live.revealed ? '' : 'primary'}`} onClick={() => setLive({ revealed: !live.revealed })}>{live.revealed ? 'Hide votes on screen' : 'Reveal votes on screen'}</button>
          </div>
          {!m.winner && t.allIn && t.outcome !== 'tie' && (
            <button className="btn primary big" onClick={() => decide(winnerId, 'votes')}>Confirm winner: {name(state, winnerId)}</button>
          )}
          {!m.winner && t.allIn && t.outcome === 'tie' && canExtend && (
            <button className="btn primary big" onClick={() => setLive({ attempt: attempt + 1, open: true, revealed: false })}>Start extension round</button>
          )}
          <div className="row wrap gap">
            <span className="muted small">Admin decides:</span>
            <button className="btn small" onClick={() => decide(m.a, 'admin')}>{name(state, m.a)} wins</button>
            <button className="btn small" onClick={() => decide(m.b, 'admin')}>{name(state, m.b)} wins</button>
            {m.winner && <button className="btn small danger" onClick={() => dispatch('battle.result', { categoryId: cat.id, matchId: m.id, winner: null })}>Clear result</button>}
          </div>
          {m.winner && <button className="btn primary big" onClick={next}>Next battle ▶</button>}
        </div>
      )}
    </div>
  );
}

export function VoteTable({ state, cat, m, t, canEdit, vote }) {
  return (
    <table className="grid votes">
      <thead><tr><th className="left">Judge</th><th>Vote</th>{canEdit && <th>Key in (hand signals)</th>}</tr></thead>
      <tbody>
        {(cat.judgeIds || []).map((j) => {
          const v = t.votes[j];
          return (
            <tr key={j}>
              <td className="left">{state.judges[j]?.name}</td>
              <td>{v === undefined ? <span className="muted">waiting…</span> : v === 'tie' ? 'TIE' : name(state, v)}</td>
              {canEdit && (
                <td className="row gap center">
                  <button className={`btn small ${v === m.a ? 'primary' : ''}`} onClick={() => vote(j, m.a)}>#{state.participants[m.a]?.number}</button>
                  <button className={`btn small ${v === 'tie' ? 'primary' : ''}`} onClick={() => vote(j, 'tie')}>Tie</button>
                  <button className={`btn small ${v === m.b ? 'primary' : ''}`} onClick={() => vote(j, m.b)}>#{state.participants[m.b]?.number}</button>
                  {v !== undefined && <button className="btn tiny" onClick={() => vote(j, null)}>✕</button>}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ---------------- Bracket tree, battle list, exports ----------------
export function BracketTree({ state, cat, big = false }) {
  const br = deriveBracket(cat);
  if (!br.rounds.length) return <Empty>No bracket yet.</Empty>;
  return (
    <div className={`bracket ${big ? 'big' : ''}`}>
      {br.rounds.map((r) => (
        <div key={r.index} className="b-round">
          <div className="b-title">{r.name}</div>
          <div className="b-matches">
            {r.matches.map((m) => (
              <div key={m.id} className={`b-match ${cat.live?.matchId === m.id ? 'live' : ''}`}>
                {[m.a, m.b].map((id, k) => (
                  <div key={k} className={`b-slot ${m.winner && m.winner === id ? 'win' : m.winner ? 'lose' : ''}`}>
                    {id ? <><span className="num">#{state.participants[id]?.number}</span> <Flag p={state.participants[id]} />{state.participants[id]?.name}</> : <span className="muted">—</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="b-round champ">
        <div className="b-title">Champion</div>
        <div className="b-matches"><div className="b-match"><div className="b-slot win">{br.champion ? <>🏆 <Flag p={state.participants[br.champion]} />{state.participants[br.champion]?.name}</> : '—'}</div></div></div>
      </div>
    </div>
  );
}

export function BattleList({ state, cat }) {
  const br = deriveBracket(cat);
  if (!br.rounds.length) return <Empty>No bracket yet.</Empty>;
  return (
    <div className="stack">
      {br.rounds.map((r) => (
        <div key={r.index} className="card stack">
          <h3>{r.name}</h3>
          {r.matches.map((m) => (
            <div key={m.id} className="pair">
              <span className="muted">{m.index + 1}.</span>
              <span className={m.winner && m.winner === m.a ? 'win' : m.winner ? 'lose' : ''}>{name(state, m.a)}</span>
              <span className="vs">vs</span>
              <span className={m.winner && m.winner === m.b ? 'win' : m.winner ? 'lose' : ''}>{name(state, m.b)}</span>
              {m.winner && <span className="muted small">→ {state.participants[m.winner]?.name} advances</span>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function BracketExports({ state, cat }) {
  const br = deriveBracket(cat);
  if (!br.rounds.length) return null;
  const ev = state.events[cat.eventId];
  const base = `${ev?.name || 'event'} - ${cat.name}`.replace(/[\\/:*?"<>|]/g, '');
  const judges = (cat.judgeIds || []).map((j) => state.judges[j]).filter(Boolean);
  const label = (id) => (id ? `#${state.participants[id]?.number} ${state.participants[id]?.name}` : '');
  const voteText = (m, a) => judges.map((j) => {
    const v = state.votes?.[`${cat.id}|${m.id}|${a}|${j.id}`];
    return v === undefined ? '' : v === 'tie' ? 'Tie' : `#${state.participants[v]?.number}`;
  });

  function exportBracket() {
    const head = ['Round', 'Battle', 'Dancer A', 'Dancer B', 'Winner', 'Decided by', ...judges.map((j) => `${j.name} (main)`), ...judges.map((j) => `${j.name} (ext)`)];
    const body = br.rounds.flatMap((r) => r.matches.map((m) => [r.name, m.index + 1, label(m.a), label(m.b), label(m.winner), m.method === 'admin' ? 'Admin' : m.winner ? 'Judges' : '', ...voteText(m, 0), ...voteText(m, 1)]));
    body.push([], ['Champion', '', label(br.champion)]);
    downloadFile(`${base} - bracket.csv`, csv([head, ...body]));
  }
  function exportOrder() {
    const head = ['Round', 'Battle', 'Dancer A', 'vs', 'Dancer B'];
    const body = br.rounds.flatMap((r) => r.matches.map((m) => [r.name, m.index + 1, label(m.a) || 'TBD', 'vs', label(m.b) || 'TBD']));
    downloadFile(`${base} - battle order.csv`, csv([head, ...body]));
  }
  return (
    <div className="row wrap gap no-print">
      <span className="spacer" />
      <button className="btn" onClick={exportBracket}>Export bracket & votes (Excel CSV)</button>
      <button className="btn" onClick={exportOrder}>Export battle order</button>
      <button className="btn" onClick={() => window.print()}>Print / PDF</button>
    </div>
  );
}
