import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useParams } from 'react-router-dom';
import './styles.css';
import { api } from './sync.js';
import AdminPage from './pages/Admin.jsx';
import MonitorPage from './pages/Monitor.jsx';
import JudgePage from './pages/Judge.jsx';
import McPage from './pages/Mc.jsx';
import DisplayPage from './pages/Display.jsx';
import PublicPage from './pages/Public.jsx';

const ROUTE = { admin: 'admin', monitor: 'm', judge: 'j', mc: 'mc', display: 'd' };
const joinPath = (role, token) => (role === 'public' ? '/live' : `/${ROUTE[role]}/${token}`);

function Home() {
  const nav = useNavigate();
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const last = localStorage.getItem('dsm.last');
  // The online copy has no admin: its front page is the public results.
  useEffect(() => { api('/api/info').then((i) => i.mode === 'cloud' && nav('/live', { replace: true })).catch(() => {}); }, []);

  async function login(e) {
    e.preventDefault();
    setErr('');
    try {
      const r = await api('/api/login', { method: 'POST', body: { pin } });
      localStorage.setItem('dsm.adminToken', r.token);
      nav('/admin');
    } catch (ex) {
      setErr(ex.message);
    }
  }

  return (
    <div className="center-page">
      <div className="card narrow">
        <h1>Dance Scoring Manager</h1>
        {last && (
          <button className="btn wide" onClick={() => nav(last)}>Continue where I left off</button>
        )}
        <form onSubmit={login} className="stack">
          <label>Admin PIN
            <input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
          </label>
          {err && <div className="error">{err}</div>}
          <button className="btn primary wide">Log in as admin</button>
        </form>
        <p className="muted small">Judges, monitor, MC and the LED display join by scanning their QR code from the admin's Devices tab.</p>
      </div>
    </div>
  );
}

function Join() {
  const { token } = useParams();
  const nav = useNavigate();
  const [err, setErr] = useState('');
  useEffect(() => {
    api('/api/whoami', { token })
      .then((a) => {
        const to = joinPath(a.role, token);
        localStorage.setItem('dsm.last', to);
        nav(to, { replace: true });
      })
      .catch((e) => setErr(e.message));
  }, [token]);
  return <div className="center-page">{err ? <div className="card narrow error">{err}. Ask the admin for a new QR code.</div> : 'Joining…'}</div>;
}

function AdminGate() {
  const token = localStorage.getItem('dsm.adminToken');
  if (!token) return <Navigate to="/" replace />;
  localStorage.setItem('dsm.last', '/admin');
  return <AdminPage token={token} />;
}

const withToken = (Comp) => function Wrapped() {
  const { token } = useParams();
  return <Comp token={token} />;
};
const Monitor = withToken(MonitorPage);
const Judge = withToken(JudgePage);
const Mc = withToken(McPage);
const Display = withToken(DisplayPage);

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/join/:token" element={<Join />} />
      <Route path="/admin" element={<AdminGate />} />
      <Route path="/m/:token" element={<Monitor />} />
      <Route path="/j/:token" element={<Judge />} />
      <Route path="/mc/:token" element={<Mc />} />
      <Route path="/d/:token" element={<Display />} />
      <Route path="/live" element={<PublicPage />} />
      <Route path="/live/:eventId" element={<PublicPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </BrowserRouter>
);
