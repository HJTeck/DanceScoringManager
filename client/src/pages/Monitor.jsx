import React from 'react';
import { useSync } from '../sync.js';
import { TopBar, Tabs, Toasts, Loading, useStored, Select, Empty } from '../ui.jsx';
import { ScoringGrid, Results } from '../views/Showcase.jsx';
import { BattleScoring, BattleResults } from '../views/Battle.jsx';
import { SmokeRun, SmokeResults } from '../views/Smoke.jsx';
import { ScreenPreview } from './AdminExtras.jsx';
import { useEventAndCategory, CategoryBar } from './Admin.jsx';

// Read-only: the hub rejects any change from a monitor link, and no edit controls are shown.
export default function MonitorPage({ token }) {
  const sync = useSync(token);
  const [tab, setTab] = useStored('monitor.tab', 'scoring');
  const sel = useEventAndCategory(sync.state, 'monitor');
  if (!sync.state) return <Loading sync={sync} />;
  const { state } = sync;
  const noop = () => 'Read only';

  return (
    <div className="app">
      <TopBar title="Monitor · view only" sync={sync}>
        {sel.events.length > 1 && <Select value={sel.eventId} onChange={sel.setEventId} options={sel.events.map((e) => ({ value: e.id, label: e.name }))} />}
      </TopBar>
      <Tabs value={tab} onChange={setTab} tabs={[['scoring', 'Scoring'], ['results', 'Results'], ['screen', 'LED Screen']]} />
      <main className="content">
        {tab !== 'screen' && <CategoryBar {...sel} />}
        {tab !== 'screen' && !sel.catId && <Empty>No categories yet.</Empty>}
        {tab === 'scoring' && sel.catId && (state.categories[sel.catId]?.type === 'smoke' ? <SmokeRun state={state} catId={sel.catId} canEdit={false} dispatch={noop} /> : state.categories[sel.catId]?.type === 'battle' ? <BattleScoring state={state} catId={sel.catId} canEdit={false} dispatch={noop} /> : <ScoringGrid state={state} catId={sel.catId} canEdit={false} dispatch={noop} />)}
        {tab === 'results' && sel.catId && (state.categories[sel.catId]?.type === 'smoke' ? <SmokeResults state={state} catId={sel.catId} /> : state.categories[sel.catId]?.type === 'battle' ? <BattleResults state={state} catId={sel.catId} canEdit={false} dispatch={noop} /> : <Results state={state} catId={sel.catId} canEdit={false} dispatch={noop} />)}
        {tab === 'screen' && state.events[sel.eventId] && <div className="card"><ScreenPreview state={state} event={state.events[sel.eventId]} /></div>}
      </main>
      <Toasts notices={sync.notices} />
    </div>
  );
}
