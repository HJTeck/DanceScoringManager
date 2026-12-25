import React, { useState } from 'react';
import { newId } from '../../../shared/model.js';
import { participantsOf } from '../../../shared/scoring.js';
import { parseRoster, duplicateNumbers } from '../../../shared/roster.js';
import { COUNTRIES, NEARBY } from '../../../shared/countries.js';
import { uploadImage } from '../sync.js';
import { Avatar, eventCategories, Empty, Flag } from '../ui.jsx';

const TYPES = [
  ['showcase', 'Showcase (judges score criteria)'],
  ['battle', 'Battle (audition → Top N bracket)'],
  ['smoke', '7 to Smoke (queue, first to N points)'],
];

// Today's date here, not in UTC (which is still yesterday until 8am in Malaysia).
const today = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const countryOption = (c) => <option key={c} value={c}>{COUNTRIES[c]}</option>;
function CountrySelect({ value, onChange }) {
  return (
    <select className="country-select" value={value || ''} title="Country (shows the flag)" onChange={(e) => onChange(e.target.value || null)}>
      <option value="">No country flag</option>
      <optgroup label="Nearby">{NEARBY.map(countryOption)}</optgroup>
      <optgroup label="All countries">{Object.keys(COUNTRIES).filter((c) => !NEARBY.includes(c)).map(countryOption)}</optgroup>
    </select>
  );
}

// Text field that saves when you leave it (avoids one change per key press).
function Field({ value, onSave, ...rest }) {
  const [v, setV] = useState(value ?? '');
  const [prev, setPrev] = useState(value);
  if (prev !== value) { setPrev(value); setV(value ?? ''); }
  return <input {...rest} value={v} onChange={(e) => setV(e.target.value)}
    onBlur={() => String(v) !== String(value ?? '') && onSave(v) && setV(value ?? '')} // refused: show the old value again
    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />;
}

function ImagePick({ token, onDone, label = 'Upload' }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className="btn small">
      {busy ? 'Uploading…' : label}
      <input type="file" accept="image/*" hidden onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        setBusy(true);
        try { onDone(await uploadImage(f, token)); } catch (ex) { alert(ex.message); }
        setBusy(false);
        e.target.value = '';
      }} />
    </label>
  );
}

export default function Setup({ state, eventId, setEventId, sync, catId, setCatId }) {
  const { dispatch, token } = sync;
  const ev = state.events[eventId];
  const patch = (coll, id, p) => dispatch('entity.patch', { coll, id, patch: p });
  const del = (coll, id, what) => confirm(`Delete ${what}? This also deletes its scores.`) && dispatch('entity.delete', { coll, id });

  function createEvent() {
    const name = prompt('Event name?');
    if (!name) return;
    const id = newId('ev_');
    dispatch('entity.put', { coll: 'events', id, value: { name, date: today(), createdAt: Date.now() } });
    setEventId(id);
  }

  function addJudge() {
    const name = prompt('Judge name?');
    if (!name) return;
    const id = newId('j_');
    if (dispatch('entity.put', { coll: 'judges', id, value: { eventId, name, createdAt: Date.now() } })) return;
    const open = eventCategories(state, eventId).filter((c) => !c.locked);
    if (open.length && confirm(`Should ${name} also judge: ${open.map((c) => c.name).join(', ')}?\n\nOK = all of them. Cancel = tick them yourself in each category.`)) {
      for (const c of open) patch('categories', c.id, { judgeIds: [...(c.judgeIds || []), id] });
    }
  }

  if (!ev) {
    return (
      <div className="card"><Empty>No event yet.</Empty><button className="btn primary" onClick={createEvent}>+ Create event</button></div>
    );
  }

  const judges = Object.values(state.judges).filter((j) => j.eventId === eventId).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const cats = eventCategories(state, eventId);
  const cat = state.categories[catId];

  return (
    <div className="setup-grid">
      <section className="card stack">
        <div className="row between"><h2>Event</h2><button className="btn small" onClick={createEvent}>+ New event</button></div>
        <label>Name <Field value={ev.name} onSave={(v) => patch('events', ev.id, { name: v })} /></label>
        <label>Date <Field type="date" value={ev.date} onSave={(v) => patch('events', ev.id, { date: v })} /></label>
        <div className="row gap">
          {ev.logo && <img src={ev.logo} alt="" className="logo-thumb" />}
          <ImagePick token={token} label={ev.logo ? 'Change logo' : 'Upload logo'} onDone={(url) => patch('events', ev.id, { logo: url })} />
          {ev.logo && <button className="btn small" onClick={() => patch('events', ev.id, { logo: null })}>Remove</button>}
        </div>
        <button className="btn small danger" onClick={() => del('events', ev.id, `the whole event "${ev.name}"`)}>Delete event</button>

        <div className="row between"><h2>Judges</h2>
          <button className="btn small" onClick={addJudge}>+ Add judge</button>
        </div>
        {!judges.length && <Empty>Add your judges, then give each one their QR code from the Devices tab.</Empty>}
        {judges.map((j) => (
          <div key={j.id} className="row gap">
            <Field value={j.name} onSave={(v) => patch('judges', j.id, { name: v })} />
            <button className="btn small icon" title="Delete" onClick={() => del('judges', j.id, `judge ${j.name}`)}>✕</button>
            {cats.length > 0 && !cats.some((c) => c.judgeIds?.includes(j.id)) && <span className="warn small">not judging any category</span>}
          </div>
        ))}

        <div className="row between"><h2>Categories</h2>
          <button className="btn small" onClick={() => {
            const name = prompt('Category name? (e.g. Open Showcase)');
            if (!name) return;
            const id = newId('c_');
            dispatch('entity.put', { coll: 'categories', id, value: {
              eventId, name, type: 'showcase', step: 0.25, createdAt: Date.now(), judgeIds: judges.map((j) => j.id),
              criteria: [{ id: newId('k_'), name: 'Choreography', max: 10 }, { id: newId('k_'), name: 'Technique', max: 10 },
                { id: newId('k_'), name: 'Musicality', max: 10 }, { id: newId('k_'), name: 'Performance', max: 10 }],
              order: [],
            } });
            setCatId(id);
          }}>+ Add category</button>
        </div>
        {cats.map((c) => (
          <button key={c.id} className={`list-item ${c.id === catId ? 'active' : ''}`} onClick={() => setCatId(c.id)}>
            <b>{c.name}</b> <span className="muted small">{c.type} · {participantsOf(state, c.id).length} participants</span>
          </button>
        ))}
      </section>

      {cat ? <CategoryEditor key={cat.id} state={state} cat={cat} judges={judges} sync={sync} del={del} patch={patch} /> : <section className="card"><Empty>Select or add a category.</Empty></section>}
    </div>
  );
}

function CategoryEditor({ state, cat, judges, sync, del, patch }) {
  const { dispatch, token } = sync;
  const parts = participantsOf(state, cat.id);
  const [bulk, setBulk] = useState('');
  const set = (p) => patch('categories', cat.id, p);
  const crits = cat.criteria || [];
  const dups = duplicateNumbers(parts);
  const dupNums = new Set(dups.map((d) => d.number));

  function addParticipants(text) {
    let order = parts.map((p) => p.id);
    const unknown = [];
    for (const { unknownCountry, ...row } of parseRoster(text, parts.map((p) => p.number))) {
      const id = newId('p_');
      if (dispatch('entity.put', { coll: 'participants', id, value: { categoryId: cat.id, ...row } })) return;
      order = [...order, id];
      if (unknownCountry) unknown.push(`${row.name}: "${unknownCountry}"`);
    }
    set({ order });
    if (unknown.length) alert(`Everyone was added, but these countries were not recognised:\n\n${unknown.join('\n')}\n\nPick the country from the list next to each name.`);
  }

  function move(i, d) {
    const order = parts.map((p) => p.id);
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    set({ order });
  }

  return (
    <section className="card stack">
      <div className="row between">
        <h2>{cat.name}</h2>
        <button className="btn small danger" onClick={() => del('categories', cat.id, `category "${cat.name}"`)}>Delete category</button>
      </div>
      {cat.locked && <div className="banner locked">🔒 This category is locked, so its format, criteria, judges and dancer list can't be changed. Unlock it in Scoring first.</div>}
      <fieldset className="plain stack" disabled={!!cat.locked}>
      <div className="row wrap gap">
        <label>Name <Field value={cat.name} onSave={(v) => set({ name: v })} /></label>
        <label>Format
          <select value={cat.type} onChange={(e) => set({ type: e.target.value })}>
            {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        {cat.type !== 'smoke' && <label>Score steps
          <select value={cat.step || 0.25} onChange={(e) => set({ step: Number(e.target.value) })}>
            <option value={0.25}>0.25 (7, 7.25, 7.5, 7.75)</option><option value={0.5}>0.5</option><option value={1}>Whole numbers</option>
          </select>
        </label>}
        {cat.type === 'smoke' && <>
          <label>Points to win <Field className="score-input" type="number" min={1} value={cat.pointsToWin ?? 7} onSave={(v) => set({ pointsToWin: Math.max(1, Number(v) || 7) })} /></label>
          <label>Time limit (minutes, blank = none) <Field className="score-input" type="number" min={1} placeholder="none" value={cat.timeLimitMin ?? ''} onSave={(v) => set({ timeLimitMin: v ? Number(v) : null })} /></label>
        </>}
      </div>

      {cat.type === 'battle' && (
        <div className="row wrap gap">
          <label>Audition judged by
            <select value={cat.auditionMode || 'panel'} onChange={(e) => set({ auditionMode: e.target.value })}>
              <option value="panel">Whole panel scores every dancer (one by one)</option>
              <option value="assigned">Each dancer has their own judge (one per judge at the same time)</option>
            </select>
          </label>
          {cat.auditionMode === 'assigned' && (
            <button className="btn small" onClick={() => {
              const js = (cat.judgeIds || []);
              if (!js.length) return alert('Tick the judges for this category first.');
              parts.forEach((p, i) => patch('participants', p.id, { auditionJudgeId: js[i % js.length] }));
            }}>Assign dancers to judges evenly</button>
          )}
        </div>
      )}

      {cat.type !== 'smoke' && <>
      <h3>{cat.type === 'battle' ? 'Audition criteria' : 'Criteria'}</h3>
      {crits.map((k, i) => (
        <div key={k.id} className="row gap">
          <Field value={k.name} onSave={(v) => set({ criteria: crits.map((x) => (x.id === k.id ? { ...x, name: v } : x)) })} />
          <span className="muted small">max</span>
          <Field className="score-input" type="number" min={1} value={k.max} onSave={(v) => set({ criteria: crits.map((x) => (x.id === k.id ? { ...x, max: Number(v) || 10 } : x)) })} />
          <button className="btn small icon" title="Remove" onClick={() => confirm(`Remove criterion "${k.name}"?`) && set({ criteria: crits.filter((x) => x.id !== k.id) })}>✕</button>
        </div>
      ))}
      <div className="row gap">
        <button className="btn small" onClick={() => set({ criteria: [...crits, { id: newId('k_'), name: `Criterion ${crits.length + 1}`, max: 10 }] })}>+ Add criterion</button>
        <span className="muted small">Max per judge: {crits.reduce((a, k) => a + Number(k.max || 0), 0)}</span>
      </div>
      </>}

      <h3>Judges for this category</h3>
      <div className="row wrap gap">
        {judges.map((j) => (
          <label key={j.id} className="chip">
            <input type="checkbox" checked={cat.judgeIds?.includes(j.id) || false}
              onChange={(e) => set({ judgeIds: e.target.checked ? [...(cat.judgeIds || []), j.id] : cat.judgeIds.filter((x) => x !== j.id) })} />
            {j.name}
          </label>
        ))}
        {!judges.length && <span className="muted">Add judges on the left first.</span>}
      </div>
      </fieldset>

      <h3>{cat.type === 'smoke' ? <>Dancers <span className="muted small">(queue order: #1 and #2 battle first; usually 8)</span></> : <>Participants <span className="muted small">(in running order)</span></>}</h3>
      {dups.map((d) => <div key={d.number} className="warn">⚠ Number {d.number} is used by {d.names.join(' and ')}. Give each dancer their own number.</div>)}
      {parts.map((p, i) => (
        <div key={p.id} className="row gap participant-row">
          <div className="order-btns">
            <button className="btn tiny" onClick={() => move(i, -1)} disabled={i === 0}>▲</button>
            <button className="btn tiny" onClick={() => move(i, 1)} disabled={i === parts.length - 1}>▼</button>
          </div>
          <span className="muted small order-no">{i + 1}.</span>
          <Avatar p={p} size={36} />
          <Field className={`num-input ${dupNums.has(Number(p.number)) ? 'dup' : ''}`} type="number" value={p.number} title="Number" onSave={(v) => patch('participants', p.id, { number: Number(v) })} />
          <Field value={p.name} placeholder="Name" onSave={(v) => patch('participants', p.id, { name: v })} />
          <Field value={p.crew} placeholder="State / crew" onSave={(v) => patch('participants', p.id, { crew: v })} />
          <span className="country-pick"><Flag p={p} /><CountrySelect value={p.country} onChange={(v) => patch('participants', p.id, { country: v })} /></span>
          {cat.type === 'battle' && cat.auditionMode === 'assigned' && (
            <select value={p.auditionJudgeId || ''} title="Audition judge" onChange={(e) => patch('participants', p.id, { auditionJudgeId: e.target.value || null })}>
              <option value="">No judge</option>
              {(cat.judgeIds || []).map((id) => <option key={id} value={id}>{state.judges[id]?.name}</option>)}
            </select>
          )}
          <ImagePick token={token} label="Photo" onDone={(url) => patch('participants', p.id, { photo: url })} />
          <button className="btn small icon" title="Delete" onClick={() => del('participants', p.id, p.name)}>✕</button>
        </div>
      ))}
      <textarea rows={6} placeholder={'Add participants, one per line:\nnumber, name, state or crew, country\n  1, Jane Lee, Penang\n  2, Yuki, Japan\n  3, Min-ho, Soul Crew, South Korea\nor just the name (numbers are given automatically)'} value={bulk} onChange={(e) => setBulk(e.target.value)} />
      <div className="row gap">
        <button className="btn primary" disabled={!bulk.trim() || cat.locked} onClick={() => { addParticipants(bulk); setBulk(''); }}>Add participants</button>
        <span className="muted small">Tip: paste straight from Excel (columns: number, name, state or crew, country). Country names are turned into flags.</span>
      </div>
    </section>
  );
}
