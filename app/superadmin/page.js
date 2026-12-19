'use client';
import { useEffect, useState } from 'react';

export default function SuperAdminPage() {
  const [secret, setSecret] = useState('');
  const [authed, setAuthed] = useState(false);
  const [shops, setShops] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = (m) => { setToast(m); setTimeout(() => setToast(''), 2500); };

  async function load(sec) {
    setBusy(true);
    setErr('');
    try {
      const r = await fetch('/api/superadmin', { headers: { 'x-superadmin-secret': sec } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setAuthed(false);
        setErr(d.error || 'Access denied');
        return;
      }
      sessionStorage.setItem('pf_sa', sec);
      setSecret(sec);
      setShops(d.shops || []);
      setAuthed(true);
    } catch {
      setErr('Network error');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const saved = sessionStorage.getItem('pf_sa');
    if (saved) load(saved);
  }, []);

  async function toggleShop(s) {
    const r = await fetch('/api/superadmin', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-superadmin-secret': secret },
      body: JSON.stringify({ id: s.id, active: !s.active }),
    });
    if (r.ok) {
      showToast(s.active ? `${s.name} suspended` : `${s.name} activated ✓`);
      load(secret);
    }
  }

  async function deleteShop(s) {
    if (!confirm(`Permanently delete "${s.name}" (${s.slug}) and all its orders/files?`)) return;
    const r = await fetch('/api/superadmin', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'x-superadmin-secret': secret },
      body: JSON.stringify({ id: s.id }),
    });
    if (r.ok) {
      showToast(`${s.name} deleted`);
      load(secret);
    }
  }

  if (!authed) {
    return (
      <main className="min-h-screen grid place-items-center p-4">
        <form onSubmit={(e) => { e.preventDefault(); load(secret); }} className="card w-full max-w-sm space-y-3 !p-6">
          <h1 className="text-2xl font-bold text-brand">VEXNOVA Super-Admin</h1>
          <p className="text-sm text-mute -mt-2">Manage PrintFlow shops & subscriptions</p>
          <input
            className="inp"
            type="password"
            placeholder="Super-Admin secret"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            required
          />
          {err && <p role="alert" className="text-red-600 text-sm">{err}</p>}
          <button className="btn w-full" disabled={busy}>{busy ? 'Checking…' : 'Open Super-Admin'}</button>
        </form>
      </main>
    );
  }

  const totalOrders = shops.reduce((s, x) => s + (x.orders_count || 0), 0);
  const totalRev = shops.reduce((s, x) => s + (x.paid_revenue || 0), 0);
  const activeCount = shops.filter((x) => x.active).length;

  return (
    <main className="max-w-4xl mx-auto p-4 pb-16 space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">VEXNOVA Super-Admin</h1>
          <p className="text-xs text-mute">Registered print shops & subscription control</p>
        </div>
        <div className="flex gap-2">
          <button className="btn2 btn-sm" onClick={() => load(secret)}>Refresh</button>
          <button className="btn2 btn-sm text-red-600" onClick={() => { sessionStorage.removeItem('pf_sa'); setAuthed(false); setSecret(''); }}>Lock</button>
        </div>
      </header>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Total shops', shops.length],
          ['Active shops', activeCount],
          ['Total orders', totalOrders],
          ['Total paid revenue', `Rs. ${totalRev}`],
        ].map(([l, v]) => (
          <div key={l} className="card">
            <p className="text-xs text-mute">{l}</p>
            <p className="text-xl font-bold">{v}</p>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        {shops.map((s) => (
          <div key={s.id} className={`card flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${!s.active ? 'opacity-70 border-red-200 bg-red-50/30' : ''}`}>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <b className="text-base">{s.name}</b>
                <span className={`pill ${s.active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                  {s.active ? 'Active' : 'Suspended'}
                </span>
              </div>
              <p className="text-xs text-mute">
                Slug: <a className="text-brand underline" href={`/s/${s.slug}`} target="_blank" rel="noreferrer">/s/{s.slug}</a>
                {' · '}{s.orders_count} orders · <b>Rs. {s.paid_revenue}</b> paid · {s.users_count} user{s.users_count === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button className={`btn2 btn-sm ${s.active ? 'text-amber-700' : 'text-green-700'}`} onClick={() => toggleShop(s)}>
                {s.active ? 'Suspend' : 'Activate'}
              </button>
              <button className="btn2 btn-sm text-red-600" onClick={() => deleteShop(s)}>Delete</button>
            </div>
          </div>
        ))}
      </div>

      {toast && <div role="status" className="fixed top-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl text-sm font-medium text-white bg-ink shadow-lg">{toast}</div>}
    </main>
  );
}
