import React from 'react';
import { useSync } from '../sync.js';
import { TopBar, Toasts, Loading, Who, Empty, Select } from '../ui.jsx';
import { useStage, StageButtons, NoJudge } from '../views/StageControl.jsx';
import { useEventAndCategory, CategoryBar } from './Admin.jsx';

// MC / host: sees the running order and moves "now on stage". Judges and the LED follow it.
export default function McPage({ token }) {
  const sync = useSync(token);
  const sel = useEventAndCategory(sync.state, 'mc');
  if (!sync.state) return <Loading sync={sync} />;
  const { state, dispatch } = sync;
  const cat = state.categories[sel.catId];

  return (
    <div className="app">
      <TopBar title="MC / Host" sync={sync}>
        {sel.events.length > 1 && <Select value={sel.eventId} onChange={sel.setEventId} options={sel.events.map((e) => ({ value: e.id, label: e.name }))} />}
      </TopBar>
      <main className="content">
        <CategoryBar {...sel} />
        {cat ? <RunningOrder state={state} cat={cat} dispatch={dispatch} /> : <Empty>No categories yet.</Empty>}
      </main>
      <Toasts notices={sync.notices} />
    </div>
  );
}

function RunningOrder({ state, cat, dispatch }) {
  const stage = useStage(state, cat, dispatch);
  const { groups, at, goTo, together, now, next, judgeName, noJudge } = stage;
  if (!groups.length) return <Empty>No participants yet.</Empty>;
  const dancer = (p, size) => <span key={p.id} className="stage-dancer"><Who p={p} size={size} />{judgeName(p) && <span className="badge">Judge: {judgeName(p)}</span>}</span>;
  return (
    <div className="stack">
      <div className="mc-now card">
        <div className="muted">NOW ON STAGE{together && at >= 0 ? ` · ROUND ${at + 1} OF ${groups.length}` : ''}</div>
        {now.length ? now.map((p) => dancer(p, now.length > 1 ? 56 : 96)) : <div className="muted">Nobody yet — press Start</div>}
        <div className="muted">UP NEXT</div>
        {next.length ? next.map((p) => dancer(p, next.length > 1 ? 32 : 48)) : <div className="muted">{now.length ? (together ? 'Last round' : 'Last performer') : '–'}</div>}
        <StageButtons stage={stage} />
        <NoJudge n={noJudge} />
      </div>
      <div className="card">
        <h3>Running order</h3>
        {groups.map((g, i) => (
          <button key={g[0].id} className={`judge-item ${i === at ? 'active' : ''} ${i < at ? 'past' : ''}`} onClick={() => goTo(i)}>
            <span className="order-no">{i + 1}.</span>
            <span className="stage-group">{g.map((p) => dancer(p, 32))}</span>
            {i === at && <span className="badge live">ON STAGE</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
