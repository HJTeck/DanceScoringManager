import React, { useEffect } from 'react';
import { useSync } from '../sync.js';
import { TopBar, Tabs, Toasts, Loading, useStored, Select, sortedEvents, eventCategories, Empty } from '../ui.jsx';
import Setup from './Setup.jsx';
import { ScoringGrid, Results } from '../views/Showcase.jsx';
import { BattleScoring, BattleResults } from '../views/Battle.jsx';
import { SmokeRun, SmokeResults } from '../views/Smoke.jsx';
import { DisplayControl, Devices, History, PublishBar } from './AdminExtras.jsx';

export function useEventAndCategory(state, prefix) {
  const [eventId, setEventId] = useStored(`${prefix}.event`, '');
  const [catId, setCatId] = useStored(`${prefix}.cat`, '');
  const events = state ? sortedEvents(state) : [];
  const validEvent = state?.events[eventId] ? eventId : events[0]?.id || '';
  const cats = state ? eventCategories(state, validEvent) : [];
  const validCat = state?.categories[catId]?.eventId === validEvent ? catId : cats[0]?.id || '';
  useEffect(() => { if (state && validEvent !== eventId) setEventId(validEvent); }, [validEvent]);
  return { eventId: validEvent, setEventId, catId: validCat, setCatId, events, cats };
}

export function CategoryBar({ cats, catId, setCatId }) {
  return (
    <div className="cat-bar">
      {cats.map((c) => (
        <button key={c.id} className={`chip ${c.id === catId ? 'active' : ''}`} onClick={() => setCatId(c.id)}>
          {c.name}{c.locked ? ' 🔒' : ''}
        </button>
      ))}
    </div>
  );
}

export default function AdminPage({ token }) {
  const sync = useSync(token);
  const [tab, setTab] = useStored('admin.tab', 'setup');
  const sel = useEventAndCategory(sync.state, 'admin');
  if (!sync.state) return <Loading sync={sync} />;
  const { state } = sync;
  const needsCat = tab === 'scoring' || tab === 'results';

  return (
    <div className="app">
      <TopBar title="Admin" sync={sync}>
        {sel.events.length > 0 && (
          <Select value={sel.eventId} onChange={sel.setEventId} options={sel.events.map((e) => ({ value: e.id, label: e.name }))} />
        )}
      </TopBar>
      <Tabs value={tab} onChange={setTab} tabs={[['setup', 'Setup'], ['scoring', 'Scoring'], ['results', 'Results'], ['display', 'LED Display'], ['devices', 'Devices & QR'], ['history', 'History']]} />
      <main className="content">
        {needsCat && <CategoryBar {...sel} />}
        {needsCat && !sel.catId && <Empty>No categories yet — add one in Setup.</Empty>}
        {tab === 'setup' && <Setup state={state} sync={sync} {...sel} />}
        {tab === 'scoring' && sel.catId && (state.categories[sel.catId]?.type === 'smoke' ? <SmokeRun state={state} catId={sel.catId} canEdit dispatch={sync.dispatch} /> : state.categories[sel.catId]?.type === 'battle' ? <BattleScoring state={state} catId={sel.catId} canEdit dispatch={sync.dispatch} /> : <ScoringGrid state={state} catId={sel.catId} canEdit dispatch={sync.dispatch} />)}
        {tab === 'results' && sel.catId && state.categories[sel.catId] && <PublishBar cat={state.categories[sel.catId]} canEdit dispatch={sync.dispatch} />}
        {tab === 'results' && sel.catId && (state.categories[sel.catId]?.type === 'smoke' ? <SmokeResults state={state} catId={sel.catId} /> : state.categories[sel.catId]?.type === 'battle' ? <BattleResults state={state} catId={sel.catId} canEdit dispatch={sync.dispatch} /> : <Results state={state} catId={sel.catId} canEdit dispatch={sync.dispatch} />)}
        {tab === 'display' && <DisplayControl state={state} eventId={sel.eventId} sync={sync} />}
        {tab === 'devices' && <Devices token={token} />}
        {tab === 'history' && <History token={token} state={state} />}
      </main>
      <Toasts notices={sync.notices} />
    </div>
  );
}
