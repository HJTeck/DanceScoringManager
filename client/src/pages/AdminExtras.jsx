import React, { useEffect, useState } from 'react';
import { api, uploadImage } from '../sync.js';
import Screen from '../views/Screen.jsx';
import { showcaseRanking } from '../../../shared/scoring.js';
import { eventCategories, Select, Empty } from '../ui.jsx';

const MODES = [
  ['logo', 'Logo / welcome'],
  ['slides', 'Sponsor slides'],
  ['stage', 'Now performing'],
  ['ranking', 'Ranking (reveal)'],
  ['message', 'Custom message'],
  ['qualifiers', 'Battle: qualifiers'],
  ['battlelist', 'Battle: who vs who'],
  ['battle', 'Battle: live matchup'],
  ['bracket', 'Battle: bracket'],
  ['smoke', '7 to Smoke board'],
];
const NEEDS_CAT = ['stage', 'ranking', 'qualifiers', 'battlelist', 'battle', 'bracket', 'smoke'];
const BATTLE_MODES = ['qualifiers', 'battlelist', 'battle', 'bracket'];

export function ScreenPreview({ state, event }) {
  return (
    <div className="preview-box"><div className="preview-inner"><Screen state={state} event={event} /></div></div>
  );
}

export function DisplayControl({ state, eventId, sync }) {
  const ev = state.events[eventId];
  if (!ev) return <Empty>Create an event first.</Empty>;
  const d = ev.display || {};
  const set = (patch) => sync.dispatch('display.set', { eventId, patch });
  const cats = eventCategories(state, eventId);
  const cat = state.categories[d.categoryId];
  const total = cat ? Math.min(Number(d.top) || Infinity, showcaseRanking(state, cat.id).length) : 0;
  const reveal = Math.min(d.revealCount ?? 0, total);

  async function addSlide(e) {
    for (const f of e.target.files) {
      const url = await uploadImage(f, sync.token);
      set({ slides: [...(state.events[eventId].display?.slides || []), url] });
    }
    e.target.value = '';
  }

  return (
    <div className="display-grid">
      <section className="card stack">
        <h2>LED screen shows</h2>
        <div className="mode-buttons">
          {MODES.map(([m, l]) => (
            <button key={m} className={`btn ${(d.mode || 'logo') === m ? 'primary' : ''}`} onClick={() => set({ mode: m })}>{l}</button>
          ))}
        </div>

        {NEEDS_CAT.includes(d.mode) && (
          <label>Category
            <Select value={d.categoryId} onChange={(v) => set({ categoryId: v, revealCount: 0 })} placeholder="Choose…"
              options={cats.filter((c) => (d.mode === 'smoke' ? c.type === 'smoke' : !BATTLE_MODES.includes(d.mode) || c.type === 'battle')).map((c) => ({ value: c.id, label: c.name }))} />
          </label>
        )}
        {d.mode === 'battle' && <p className="muted small">Shows the live battle. Votes appear on screen only when you press "Reveal votes on screen" in Scoring → Run battles.</p>}

        {d.mode === 'ranking' && cat && (
          <div className="stack reveal-box">
            <div className="row gap wrap">
              <label>Show top <input className="score-input" type="number" min={1} placeholder="all" value={d.top ?? ''} onChange={(e) => set({ top: e.target.value ? Number(e.target.value) : null, revealCount: 0 })} /></label>
              <label className="row gap"><input type="checkbox" checked={d.showScores !== false} onChange={(e) => set({ showScores: e.target.checked })} /> Show scores</label>
            </div>
            <div className="big-stat">Revealed {reveal} of {total} <span className="muted small">(from last place up)</span></div>
            <div className="row gap wrap">
              <button className="btn" onClick={() => set({ revealCount: 0 })}>Hide all</button>
              <button className="btn" disabled={reveal === 0} onClick={() => set({ revealCount: reveal - 1 })}>◀ Back</button>
              <button className="btn primary big" disabled={reveal >= total} onClick={() => set({ revealCount: reveal + 1 })}>
                Reveal {reveal >= total ? '—' : `#${total - reveal}`} ▶
              </button>
              <button className="btn" onClick={() => set({ revealCount: total })}>Reveal all</button>
            </div>
            {!cat.locked && <div className="warn small">⚠ This category is not locked yet. Lock it in Scoring before revealing.</div>}
          </div>
        )}

        {(d.mode === 'message' || d.mode === 'logo') && (
          <label>{d.mode === 'logo' ? 'Subtitle (optional)' : 'Message'}
            <input value={d.message || ''} onChange={(e) => set({ message: e.target.value })} placeholder="e.g. Battle starts at 3:00 PM" />
          </label>
        )}

        {d.mode === 'slides' && (
          <div className="stack">
            <div className="row wrap gap">
              {(d.slides || []).map((url, i) => (
                <div key={url + i} className="slide-thumb">
                  <img src={url} alt="" />
                  <button className="btn tiny" onClick={() => set({ slides: d.slides.filter((_, j) => j !== i) })}>✕</button>
                </div>
              ))}
            </div>
            <div className="row gap">
              <label className="btn">+ Add slides<input type="file" accept="image/*" multiple hidden onChange={addSlide} /></label>
              <label>Seconds each <input className="score-input" type="number" min={2} value={d.slideSeconds || 8} onChange={(e) => set({ slideSeconds: Number(e.target.value) })} /></label>
            </div>
          </div>
        )}

        <h3>Backdrop</h3>
        <div className="row gap">
          <label className="btn small">{d.backdrop ? 'Change backdrop' : 'Upload LED backdrop'}
            <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) set({ backdrop: await uploadImage(f, sync.token) }); }} />
          </label>
          {d.backdrop && <button className="btn small" onClick={() => set({ backdrop: null })}>Use default dark</button>}
        </div>
      </section>
      <section className="card stack">
        <h2>Live preview</h2>
        <ScreenPreview state={state} event={ev} />
        <p className="muted small">Open the LED Display link (Devices tab) on the computer connected to the LED and press F11 for full screen. It adapts to any screen size.</p>
      </section>
    </div>
  );
}

export function Devices({ token }) {
  const [data, setData] = useState(null);
  const [base, setBase] = useState('');
  const [err, setErr] = useState('');
  const load = (b = base) => api('/api/links' + (b ? `?base=${encodeURIComponent(b)}` : ''), { token }).then((r) => { setData(r); setBase(r.base); }).catch((e) => setErr(e.message));
  useEffect(() => { load(''); }, []);
  if (err) return <div className="error">{err}</div>;
  if (!data) return <div className="muted">Loading…</div>;

  async function reset(l) {
    if (!confirm(`Make a new link for ${l.label}? The old QR code stops working and that device must scan again.`)) return;
    await api('/api/links/reset', { token, method: 'POST', body: { role: l.role, judgeId: l.judgeId } });
    load();
  }

  return (
    <div className="stack">
      <CloudPanel token={token} localPublic={`${base}/live`} />
      <div className="card row wrap gap">
        <span>Devices connect to:</span>
        <select value={base} onChange={(e) => load(e.target.value)}>
          {[...new Set([data.base, ...data.hosts])].map((h) => <option key={h}>{h}</option>)}
        </select>
        <span className="muted small">All devices must be on the same Wi-Fi as this hub. If there are several addresses, pick the one on the router's network (usually 192.168.x.x).</span>
      </div>
      <div className="qr-grid">
        {data.links.map((l) => (
          <div key={l.url} className="card qr-card">
            <h3>{l.label}</h3>
            <img src={l.qr} alt="QR code" />
            <input readOnly value={l.url} onFocus={(e) => e.target.select()} />
            <div className="row gap">
              <button className="btn small" onClick={() => navigator.clipboard?.writeText(l.url)}>Copy</button>
              <a className="btn small" href={l.url} target="_blank" rel="noreferrer">Open</a>
              <button className="btn small" onClick={() => reset(l)}>New link</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function History({ token, state }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api('/api/history?limit=500', { token }).then(setRows); }, [token]);
  if (!rows) return <div className="muted">Loading…</div>;
  const who = (a) => (a?.role === 'judge' ? `Judge ${state.judges[a.judgeId]?.name || a.judgeId}` : a?.role);
  const what = (op) => {
    const p = op.payload;
    const part = state.participants[p.participantId];
    const cat = state.categories[p.categoryId];
    switch (op.type) {
      case 'score.set': {
        const k = cat?.criteria?.find((c) => c.id === p.criterionId);
        return `${cat?.name || '?'} · #${part?.number ?? '?'} ${part?.name ?? ''} · ${state.judges[p.judgeId]?.name || '?'} · ${k?.name || '?'} = ${p.value ?? '(cleared)'}`;
      }
      case 'score.submit': return `${cat?.name || '?'} · #${part?.number ?? '?'} ${part?.name ?? ''} · ${p.submitted ? 'submitted' : 'reopened'}`;
      case 'entity.put': return `Added ${p.coll.slice(0, -1)}: ${p.value?.name ?? p.id}`;
      case 'entity.patch': return `Changed ${p.coll.slice(0, -1)} ${state[p.coll]?.[p.id]?.name ?? p.id}: ${Object.keys(p.patch).join(', ')}`;
      case 'entity.delete': return `Deleted ${p.coll.slice(0, -1)} ${p.id}`;
      case 'stage.set': return `${cat?.name || '?'} · on stage: ${state.participants[p.currentId]?.name ?? '–'}`;
      case 'display.set': return `Display: ${Object.entries(p.patch).map(([k, v]) => `${k}=${typeof v === 'object' ? '…' : v}`).join(', ')}`;
      default: return op.type;
    }
  };
  return (
    <div className="card">
      <div className="row between"><h2>History (latest first)</h2><a className="btn small" href={`/api/backup?token=${token}`}>Download full backup</a></div>
      <div className="table-wrap">
        <table className="grid history">
          <thead><tr><th>Time</th><th>By</th><th className="left">Change</th></tr></thead>
          <tbody>
            {rows.map((op) => (
              <tr key={op.id}><td>{new Date(op.ts).toLocaleTimeString()}</td><td>{who(op.actor)}</td><td className="left">{what(op)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------- Public page: per-category publish setting ----------------
const PUBLISH = [
  ['off', 'Hidden', 'Not on the public page'],
  ['lineup', 'Line-up', 'Dancers, running order, who is on stage, battle pairings and winners. No scores.'],
  ['results', 'Results', 'Everything in Line-up plus scores and rankings.'],
];
export function PublishBar({ cat, dispatch, canEdit }) {
  const cur = cat.public || 'off';
  return (
    <div className="card row wrap gap">
      <b>Public results page:</b>
      {PUBLISH.map(([v, l, tip]) => (
        <button key={v} title={tip} disabled={!canEdit} className={`btn small ${cur === v ? 'primary' : ''}`}
          onClick={() => dispatch('entity.patch', { coll: 'categories', id: cat.id, patch: { public: v } })}>{l}</button>
      ))}
      <span className="muted small">{PUBLISH.find((x) => x[0] === cur)[2]}</span>
    </div>
  );
}

// ---------------- Cloud copy setup + status ----------------
function ago(ts) {
  if (!ts) return '';
  const s = Math.round((Date.now() - ts) / 1000);
  return s < 5 ? 'just now' : s < 90 ? `${s}s ago` : `${Math.round(s / 60)} min ago`;
}

export function CloudPanel({ token, localPublic }) {
  const [info, setInfo] = useState(null);
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const load = () => api('/api/cloud', { token }).then((r) => { setInfo(r); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, []);
  if (!info) return <div className="card muted">{err || 'Loading cloud status…'}</div>;

  async function save(body) {
    try {
      setInfo(await api('/api/cloud', { token, method: 'POST', body }));
      setEditing(false); setKey(''); load();
    } catch (e) { setErr(e.message); }
  }
  const configured = info.url && info.hasKey;
  const label = { off: 'Off', connecting: 'Connecting…', syncing: `Sending changes…`, ok: `Synced ${ago(info.lastOk)}`, error: `Not synced: ${info.error}` }[info.state];

  return (
    <div className="card stack">
      <div className="row between wrap gap">
        <h2>Online copy (cloud)</h2>
        {configured && <span className={`cloud-state ${info.paused ? '' : info.state}`}>{info.paused ? 'Paused' : label}{info.state === 'error' && info.pending ? ` · ${info.pending} changes waiting` : ''}</span>}
      </div>
      <p className="muted small">
        The hub keeps working without internet. When the laptop is online, every change is copied to the cloud in the background,
        so anyone can follow the public results and you can monitor remotely. Choose what is public per category in the Results tab.
      </p>
      {(!configured || editing) ? (
        <div className="stack">
          <label>Cloud address<input placeholder="https://dance-scoring.your-name.workers.dev" value={url || info.url} onChange={(e) => setUrl(e.target.value)} /></label>
          <label>Cloud key<input type="password" placeholder={info.hasKey ? '(unchanged)' : 'paste the key from the setup script'} value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <div className="row gap">
            <button className="btn primary" onClick={() => save({ url: url || info.url, key })}>Save & connect</button>
            {editing && <button className="btn" onClick={() => setEditing(false)}>Cancel</button>}
          </div>
          <p className="muted small">First time? Run <code>npm run cloud:setup</code> on this laptop (see README, “Online copy”). It prints the address and key.</p>
        </div>
      ) : (
        <div className="row gap wrap">
          <button className="btn small" onClick={() => setEditing(true)}>Change address / key</button>
          <button className="btn small" onClick={() => save({ paused: !info.paused })}>{info.paused ? 'Resume syncing' : 'Pause syncing'}</button>
          <span className="muted small">{info.url}</span>
        </div>
      )}
      {err && <div className="error">{err}</div>}
      {configured && info.links && (
        <div className="cloud-links">
          {info.links.map((l) => (
            <div key={l.label} className="qr-card">
              <h3>{l.label}</h3>
              <img src={l.qr} alt="QR code" />
              <input readOnly value={l.url} onFocus={(e) => e.target.select()} />
              <div className="row gap">
                <button className="btn small" onClick={() => navigator.clipboard?.writeText(l.url)}>Copy</button>
                <a className="btn small" href={l.url} target="_blank" rel="noreferrer">Open</a>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="muted small">On the venue Wi-Fi the public page also works without internet: <a href={localPublic} target="_blank" rel="noreferrer">{localPublic}</a></p>
    </div>
  );
}
