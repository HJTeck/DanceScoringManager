import React from 'react';
import { useSync } from '../sync.js';
import Screen from '../views/Screen.jsx';

// LED screen: follows whichever event the admin controlled most recently. Tap/click for full screen.
export default function DisplayPage({ token }) {
  const sync = useSync(token);
  if (!sync.state) return <div className="screen"><div className="scr-center scr-muted">Connecting…</div></div>;
  const events = Object.values(sync.state.events);
  const event = events.sort((a, b) => (b.display?.updatedAt || b.createdAt || 0) - (a.display?.updatedAt || a.createdAt || 0))[0];
  return (
    <div className="display-page" onDoubleClick={() => document.documentElement.requestFullscreen?.()}>
      <Screen state={sync.state} event={event} />
      {sync.status !== 'online' && <div className="scr-offline">●</div>}
    </div>
  );
}
