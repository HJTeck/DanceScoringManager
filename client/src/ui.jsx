import React, { useState } from 'react';
import { countryName, fromText } from '../../shared/countries.js';

export function fmt(n) {
  if (n === undefined || n === null || n === '') return '–';
  return Number(n).toFixed(2).replace(/\.?0+$/, '');
}

export function StatusPill({ status, pending }) {
  const label = {
    online: pending ? `Online · sending ${pending}` : 'Online · synced',
    offline: pending ? `Offline · ${pending} waiting` : 'Offline · reconnecting',
    connecting: 'Connecting…',
    invalid: 'Link not valid',
  }[status];
  return <span className={`pill status-${status}`}>{label}</span>;
}

export function Toasts({ notices }) {
  return (
    <div className="toasts">
      {notices.map((n) => (
        <div key={n.id} className={`toast ${n.kind}`}>{n.text}</div>
      ))}
    </div>
  );
}

export function TopBar({ title, sync, children }) {
  return (
    <header className="topbar">
      <div className="topbar-title">{title}</div>
      <div className="topbar-right">
        {children}
        <StatusPill status={sync.status} pending={sync.pending} />
      </div>
    </header>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <nav className="tabs">
      {tabs.map(([id, label]) => (
        <button key={id} className={value === id ? 'active' : ''} onClick={() => onChange(id)}>{label}</button>
      ))}
    </nav>
  );
}

export function useStored(key, initial) {
  const [v, setV] = useState(() => {
    const s = localStorage.getItem(key);
    return s === null ? initial : JSON.parse(s);
  });
  const set = (x) => { setV(x); localStorage.setItem(key, JSON.stringify(x)); };
  return [v, set];
}

export function Select({ value, onChange, options, placeholder }) {
  return (
    <select value={value || ''} onChange={(e) => onChange(e.target.value)}>
      {placeholder && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Avatar({ p, size = 40 }) {
  if (p?.photo) return <img className="avatar" src={p.photo} alt="" style={{ width: size, height: size }} />;
  return <div className="avatar placeholder" style={{ width: size, height: size, fontSize: size * 0.4 }}>{p?.number ?? '?'}</div>;
}

// Country flag picture; nothing if the dancer has no country.
export function Flag({ p }) {
  const name = countryName(p);
  return name ? <img className="flag" src={`/flags/${p.country}.svg`} alt={name} title={name} /> : null;
}

// Flag, country name and state / crew on one line.
export function From({ p }) {
  const text = fromText(p);
  return text ? <><Flag p={p} />{text}</> : null;
}

export function Who({ p, size = 40 }) {
  if (!p) return null;
  return (
    <div className="who">
      <Avatar p={p} size={size} />
      <div>
        <div className="who-name"><span className="num">#{p.number}</span> {p.name}</div>
        {fromText(p) && <div className="muted small"><From p={p} /></div>}
      </div>
    </div>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function Loading({ sync }) {
  if (sync.status === 'invalid') return <div className="center-page"><div className="card narrow error">This link is no longer valid. Ask the admin for a new QR code.</div></div>;
  return <div className="center-page muted">Connecting to the hub…</div>;
}

export function eventCategories(state, eventId) {
  return Object.values(state.categories).filter((c) => c.eventId === eventId).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export function sortedEvents(state) {
  return Object.values(state.events).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function downloadFile(name, content, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([type.startsWith('text/csv') ? '\ufeff' + content : content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const csv = (rows) => rows.map((r) => r.map((c) => {
  const s = c === undefined || c === null ? '' : String(c);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(',')).join('\r\n');
