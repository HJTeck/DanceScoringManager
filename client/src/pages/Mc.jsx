import React from 'react';
import { useSync } from '../sync.js';
import { participantsOf } from '../../../shared/scoring.js';
import { TopBar, Toasts, Loading, Who, Empty, Select } from '../ui.jsx';
import { useEventAndCategory, CategoryBar } from './Admin.jsx';

// MC / host: sees the running order and moves "now on stage". Judges and the LED follow it.
export default function McPage({ token }) {
  const sync = useSync(token);
  const sel = useEventAndCategory(sync.state, 'mc');
  if (!sync.state) return <Loading sync={sync} />;
  const { state, dispatch } = sync;
  const cat = state.categories[sel.catId];
  const parts = cat ? participantsOf(state, cat.id) : [];
  const curIdx = parts.findIndex((p) => p.id === cat?.stage?.currentId);
  const cur = parts[curIdx];
  const next = parts[curIdx + 1];
  const goTo = (i) => dispatch('stage.set', { categoryId: cat.id, currentId: parts[i]?.id ?? null, nextId: parts[i + 1]?.id ?? null });

  return (
    <div className="app">
      <TopBar title="MC / Host" sync={sync}>
        {sel.events.length > 1 && <Select value={sel.eventId} onChange={sel.setEventId} options={sel.events.map((e) => ({ value: e.id, label: e.name }))} />}
      </TopBar>
      <main className="content">
        <CategoryBar {...sel} />
        {!cat ? <Empty>No categories yet.</Empty> : !parts.length ? <Empty>No participants yet.</Empty> : (
          <div className="stack">
            <div className="mc-now card">
              <div className="muted">NOW ON STAGE</div>
              {cur ? <Who p={cur} size={96} /> : <div className="muted">Nobody yet — press Start</div>}
              <div className="muted">UP NEXT</div>
              {next ? <Who p={next} size={48} /> : <div className="muted">{cur ? 'Last performer' : '–'}</div>}
              <div className="row gap">
                <button className="btn" disabled={curIdx <= 0} onClick={() => goTo(curIdx - 1)}>◀ Back</button>
                <button className="btn primary big grow" disabled={curIdx >= parts.length - 1} onClick={() => goTo(curIdx + 1)}>
                  {cur ? 'Next performer ▶' : 'Start ▶'}
                </button>
                {cur && <button className="btn" onClick={() => dispatch('stage.set', { categoryId: cat.id, currentId: null, nextId: null })}>Clear</button>}
              </div>
            </div>
            <div className="card">
              <h3>Running order</h3>
              {parts.map((p, i) => (
                <button key={p.id} className={`judge-item ${i === curIdx ? 'active' : ''} ${i < curIdx ? 'past' : ''}`} onClick={() => goTo(i)}>
                  <span className="order-no">{i + 1}.</span><Who p={p} size={32} />
                  {i === curIdx && <span className="badge live">ON STAGE</span>}
                </button>
              ))}
            </div>
          </div>
        )}
      </main>
      <Toasts notices={sync.notices} />
    </div>
  );
}
