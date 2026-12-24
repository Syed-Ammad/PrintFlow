'use client';
import { useEffect, useState } from 'react';

export default function SuperAdminPage() {
  const [secret, setSecret] = useState('');
  const [showLogin, setShowLogin] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [shops, setShops] = useState([]);
  const [regSecret, setRegSecret] = useState('');
  const [showReg, setShowReg] = useState(false);
  const [newPw, setNewPw] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [resetShop, setResetShop] = useState(null);
  const [resetLink, setResetLink] = useState('');
  const [tempPw, setTempPw] = useState('');
  const [showTempPw, setShowTempPw] = useState(false);

  const showToast = (m) => { setToast(m); setTimeout(() => setToast(''), 2600); };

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
      setRegSecret(d.settings?.registerSecret ?? '');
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

  async function saveActivationCode(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await fetch('/api/superadmin', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-superadmin-secret': secret },
        body: JSON.stringify({ registerSecret: regSecret }),
      });
      const d = await r.json().catch(() => ({}));
      showToast(r.ok ? (regSecret.trim() ? 'Activation code updated ✓' : 'Activation code disabled') : (d.error || 'Update failed'));
    } finally {
      setSaving(false);
    }
  }

  async function saveSuperAdminPw(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await fetch('/api/superadmin', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-superadmin-secret': secret },
        body: JSON.stringify({ newPassword: newPw }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        showToast(d.error || 'Could not update password');
      } else {
        sessionStorage.setItem('pf_sa', newPw);
        setSecret(newPw);
        setNewPw('');
        showToast('Super-Admin password updated ✓');
      }
    } finally {
      setSaving(false);
    }
  }

  async function generateOwnerResetLink() {
    if (!resetShop) return;
    setSaving(true);
    try {
      const r = await fetch('/api/superadmin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-superadmin-secret': secret },
        body: JSON.stringify({ shopId: resetShop.id, action: 'reset_link' }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        showToast(d.error || 'Could not generate reset link');
      } else {
        setResetLink(d.resetUrl);
        showToast('30-minute reset link generated ✓');
      }
    } finally {
      setSaving(false);
    }
  }

  async function setOwnerTempPassword(e) {
    e.preventDefault();
    if (!resetShop) return;
    setSaving(true);
    try {
      const r = await fetch('/api/superadmin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-superadmin-secret': secret },
        body: JSON.stringify({ shopId: resetShop.id, action: 'set_password', password: tempPw }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        showToast(d.error || 'Could not reset password');
      } else {
        setTempPw('');
        setResetShop(null);
        showToast(`Password updated for ${d.ownerEmail} ✓`);
      }
    } finally {
      setSaving(false);
    }
  }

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
          <div className="flex items-center gap-2.5">
            <img src="/logo.svg" alt="PrintFlow" className="w-9 h-9 rounded-xl shadow-sm shrink-0" />
            <div>
              <h1 className="text-xl font-bold text-brand leading-tight">VEXNOVA Super-Admin</h1>
              <p className="text-xs text-mute">Manage PrintFlow shops & subscriptions</p>
            </div>
          </div>
          <div className="relative">
            <input
              className="inp pr-16"
              type={showLogin ? 'text' : 'password'}
              placeholder="Super-Admin password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              required
            />
            <button type="button" className="absolute right-2 top-2 min-h-8 px-2 text-sm text-brand" onClick={() => setShowLogin(!showLogin)}>
              {showLogin ? 'Hide' : 'Show'}
            </button>
          </div>
          {err && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{err}</p>}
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
        <div className="flex items-center gap-2.5">
          <img src="/logo.svg" alt="PrintFlow" className="w-9 h-9 rounded-xl shadow-sm shrink-0" />
          <div>
            <h1 className="text-xl font-bold text-ink leading-tight">VEXNOVA Super-Admin</h1>
            <p className="text-xs text-mute">Registered print shops & subscription control</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button className="btn2 btn-sm" onClick={() => load(secret)}>Refresh</button>
          <button className="btn2 btn-sm text-red-600 dark:text-red-400" onClick={() => { sessionStorage.removeItem('pf_sa'); setAuthed(false); setSecret(''); }}>Lock</button>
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

      <div className="grid md:grid-cols-2 gap-3">
        <form onSubmit={saveActivationCode} className="card space-y-2.5">
          <div>
            <h2 className="font-semibold text-sm">Shop Registration Activation Code</h2>
            <p className="text-xs text-mute">Required on /register to create a new shop (leave blank to allow open signup).</p>
          </div>
          <div className="relative">
            <input
              className="inp pr-16 !min-h-10 text-sm"
              type={showReg ? 'text' : 'password'}
              placeholder="e.g. VEXNOVA-2026"
              value={regSecret}
              onChange={(e) => setRegSecret(e.target.value)}
            />
            <button type="button" className="absolute right-2 top-1 min-h-8 px-2 text-xs text-brand" onClick={() => setShowReg(!showReg)}>
              {showReg ? 'Hide' : 'Show'}
            </button>
          </div>
          <button className="btn btn-sm w-full" disabled={saving}>Save activation code</button>
        </form>

        <form onSubmit={saveSuperAdminPw} className="card space-y-2.5">
          <div>
            <h2 className="font-semibold text-sm">Change Super-Admin Password</h2>
            <p className="text-xs text-mute">Takes effect immediately (minimum 8 characters).</p>
          </div>
          <div className="relative">
            <input
              className="inp pr-16 !min-h-10 text-sm"
              type={showNewPw ? 'text' : 'password'}
              placeholder="New Super-Admin password"
              minLength={8}
              maxLength={100}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              required
            />
            <button type="button" className="absolute right-2 top-1 min-h-8 px-2 text-xs text-brand" onClick={() => setShowNewPw(!showNewPw)}>
              {showNewPw ? 'Hide' : 'Show'}
            </button>
          </div>
          <button className="btn2 btn-sm w-full" disabled={saving}>Update Super-Admin password</button>
        </form>
      </div>

      <div className="space-y-3">
        {shops.map((s) => (
          <div key={s.id} className={`card flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${!s.active ? 'opacity-75 border-red-300 dark:border-red-500/40 bg-red-50/30 dark:bg-red-500/10' : ''}`}>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <b className="text-base">{s.name}</b>
                <span className={`pill ${s.active ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'}`}>
                  {s.active ? 'Active' : 'Suspended'}
                </span>
              </div>
              <p className="text-xs text-mute">
                Slug: <a className="text-brand underline" href={`/s/${s.slug}`} target="_blank" rel="noreferrer">/s/{s.slug}</a>
                {s.owner_email ? ` · Owner: ${s.owner_email}` : ''}
              </p>
              <p className="text-xs text-mute">
                {s.orders_count} orders · <b className="text-ink">Rs. {s.paid_revenue}</b> paid · {s.users_count} user{s.users_count === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex gap-2 flex-wrap shrink-0">
              <button className="btn2 btn-sm !text-brand !border-blue-300 dark:!border-blue-500/40" onClick={() => { setResetShop(s); setResetLink(''); setTempPw(''); }}>
                Reset Owner PW
              </button>
              <button className={`btn2 btn-sm ${s.active ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'}`} onClick={() => toggleShop(s)}>
                {s.active ? 'Suspend' : 'Activate'}
              </button>
              <button className="btn2 btn-sm text-red-600 dark:text-red-400" onClick={() => deleteShop(s)}>Delete</button>
            </div>
          </div>
        ))}
      </div>

      {resetShop && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-[2px]" onClick={() => setResetShop(null)}>
          <div role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} className="slide-up bg-surface text-ink border border-line w-full md:max-w-md rounded-t-2xl md:rounded-2xl p-5 space-y-4">
            <div className="flex justify-between items-center gap-2">
              <div>
                <h2 className="font-bold text-base">Reset Owner Password</h2>
                <p className="text-xs text-mute">{resetShop.name} · {resetShop.owner_email || 'Owner'}</p>
              </div>
              <button aria-label="Close" className="w-9 h-9 rounded-full hover:bg-bg" onClick={() => setResetShop(null)}>✕</button>
            </div>

            <div className="space-y-2 border-b border-line pb-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-mute">Option 1 — Send 30-Min Reset Link (Recommended)</p>
              <button type="button" className="btn btn-sm w-full" disabled={saving} onClick={generateOwnerResetLink}>
                Generate Reset Link for WhatsApp
              </button>
              {resetLink && (
                <div className="rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-400/30 p-2.5 space-y-2">
                  <code className="block text-[11px] font-mono break-all text-ink">{resetLink}</code>
                  <button type="button" className="btn2 btn-sm w-full" onClick={() => { navigator.clipboard?.writeText(resetLink); showToast('Reset link copied ✓'); }}>
                    Copy Reset Link
                  </button>
                </div>
              )}
            </div>

            <form onSubmit={setOwnerTempPassword} className="space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-mute">Option 2 — Set Temporary Password Directly</p>
              <div className="relative">
                <input
                  className="inp pr-16 !min-h-10 text-sm"
                  type={showTempPw ? 'text' : 'password'}
                  placeholder="New password (8+ characters)"
                  minLength={8}
                  maxLength={100}
                  value={tempPw}
                  onChange={(e) => setTempPw(e.target.value)}
                  required
                />
                <button type="button" className="absolute right-2 top-1 min-h-8 px-2 text-xs text-brand" onClick={() => setShowTempPw(!showTempPw)}>
                  {showTempPw ? 'Hide' : 'Show'}
                </button>
              </div>
              <button className="btn2 btn-sm w-full" disabled={saving}>Set Temporary Password</button>
            </form>
          </div>
        </div>
      )}

      {toast && <div role="status" className="fixed top-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-slate-900 dark:bg-blue-600 shadow-lg">{toast}</div>}
    </main>
  );
}
