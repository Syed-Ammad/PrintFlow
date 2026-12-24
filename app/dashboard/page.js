'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FLOW, LABEL, ACTIVE, ago, minutesAgo, parseDb } from '@/lib/status';
import { priceDoc } from '@/lib/pricing';

async function call(url, method = 'GET', body) {
  try {
    const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body && JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (Array.isArray(d)) return { items: d, ok: r.ok, code: r.status };
    return { ...d, ok: r.ok, code: r.status };
  } catch { return { ok: false, code: 0, error: 'No connection to the server' }; }
}
const COLOR = {
  submitted: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  approved: 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300',
  hold: 'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300',
  printing: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300',
  ready: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
  collected: 'bg-slate-100 text-slate-600 dark:bg-slate-700/60 dark:text-slate-300',
  cancelled: 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300',
};
const ACCENT = {
  submitted: 'border-l-4 border-l-amber-500',
  approved: 'border-l-4 border-l-blue-500',
  hold: 'border-l-4 border-l-orange-500',
  printing: 'border-l-4 border-l-indigo-500',
  ready: 'border-l-4 border-l-emerald-500',
  collected: 'border-l-4 border-l-slate-300 dark:border-l-slate-600',
  cancelled: 'border-l-4 border-l-red-500',
};
const PAY = {
  pending: ['Cash pending', 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'],
  paid: ['Paid', 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'],
  refunded: ['Refunded', 'bg-slate-100 text-slate-600 dark:bg-slate-700/60 dark:text-slate-300'],
};
const NAV = [['orders', '🖨️', 'Orders'], ['reports', '📊', 'Reports'], ['pricing', '💰', 'Pricing'], ['settings', '⚙️', 'Shop']];

function Sheet({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className="slide-up bg-surface/90 dark:bg-surface/85 backdrop-blur-xl text-ink border border-white/60 dark:border-white/15 w-full md:max-w-md rounded-t-2xl md:rounded-2xl p-4 space-y-3 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl">
        <div className="flex justify-between items-center"><h2 className="font-bold text-lg">{title}</h2><button aria-label="Close" className="w-10 h-10 rounded-full hover:bg-bg" onClick={onClose}>✕</button></div>{children}
      </div>
    </div>
  );
}

function Login({ onOk }) {
  const [f, setF] = useState({ email: '', password: '' }); const [err, setErr] = useState(''); const [show, setShow] = useState(false); const [busy, setBusy] = useState(false);
  async function go(e) {
    e.preventDefault(); setBusy(true); setErr('');
    const r = await call('/api/auth', 'POST', f); setBusy(false);
    r.ok ? onOk() : setErr(r.error || 'Login failed');
  }
  return (
    <main className="min-h-screen grid place-items-center p-4">
      <form onSubmit={go} className="card w-full max-w-sm space-y-3 !p-6">
        <div className="flex items-center gap-3">
          <img src="/logo.svg" alt="PrintFlow" className="w-10 h-10 rounded-xl shadow-sm shrink-0" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-brand">Welcome back</p>
            <h1 className="text-xl font-bold text-ink leading-tight">PrintFlow Dashboard</h1>
          </div>
        </div>
        <p className="text-xs text-mute">Sign in to manage your print queue, pricing, and shop QR.</p>
        <input className="inp" type="email" autoComplete="username" placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
        <div className="relative"><input className="inp pr-16" type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="Password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
          <button type="button" className="absolute right-2 top-2 min-h-8 px-2 text-sm text-brand" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></div>
        <div className="text-right -mt-1">
          <a href="/reset-password" className="text-xs font-semibold text-brand hover:underline">Forgot password?</a>
        </div>
        {err && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{err}</p>}
        <button className="btn w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="text-xs text-mute text-center pt-1">
          New print shop? <a href="/register" className="text-brand font-semibold hover:underline">Register your shop</a>
        </p>
      </form>
    </main>
  );
}

function OrderCard({ o, act, onCancel, onPrint, agent, busy }) {
  const [open, setOpen] = useState(false);
  const wait = minutesAgo(o.created_at), live = ['submitted', 'approved'].includes(o.status);
  const sheets = o.docs.reduce((s, d) => s + d.print_pages * d.settings.copies, 0);
  const next = o.status === 'ready'
    ? (o.pay_status === 'paid' ? ['Hand over to customer', { status: 'collected' }] : [`Receive Rs. ${o.total} & hand over`, { status: 'collected', pay: 'paid' }])
    : { submitted: ['Approve order', { status: 'approved' }], approved: ['Start printing', { status: 'printing' }], printing: ['Mark ready', { status: 'ready' }], hold: ['Resume', { status: 'approved' }] }[o.status];
  const canAutoPrint = !!(agent?.autoPrint && agent?.online && ['submitted', 'approved', 'printing'].includes(o.status) && o.docs.some((d) => d.available));
  const payBadge = () => {
    if (o.pay_status === 'paid') {
      const m = o.payment_method === 'easypaisa' ? 'Easypaisa' : o.payment_method === 'jazzcash' ? 'JazzCash' : o.payment_method === 'sandbox' ? 'Online' : 'Cash';
      return [`Paid · ${m}`, 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'];
    }
    return PAY[o.pay_status];
  };
  const [payLabel, payCls] = payBadge();
  return (
    <article className={`card space-y-3 slide-up ${ACCENT[o.status] || ''} ${o.urgent && ACTIVE.includes(o.status) ? 'ring-2 ring-amber-400/80 dark:ring-amber-400/60' : ''}`}>
      <button className="w-full text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <div className="flex justify-between items-start gap-2">
          <div className="min-w-0"><p className="font-bold text-ink">{o.urgent ? '⭐ ' : ''}{o.order_no}</p><p className="text-sm text-mute">{o.docs.length} file{o.docs.length > 1 && 's'} · {sheets} pages · {ago(o.created_at)}</p></div>
          <div className="text-right shrink-0"><p className="font-bold text-ink">Rs. {o.total}</p><span className={`pill ${payCls}`}>{payLabel}</span></div>
        </div>
        <div className="mt-2 flex items-center gap-2 flex-wrap"><span className={`pill ${COLOR[o.status]}`}>{LABEL[o.status]}</span>
          {live && wait >= 15 && <span className="pill bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300">Waiting {wait} min</span>}
          {o.customer_note && <span className="pill bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">Note</span>}
          {o.phone && <span className="text-xs text-mute">{o.phone}</span>}<span className="ml-auto text-mute text-sm">{open ? '▲' : '▼'}</span></div>
      </button>
      {o.customer_note && (
        <div className="rounded-xl bg-blue-50/80 dark:bg-blue-500/10 border border-blue-200/80 dark:border-blue-400/30 px-3 py-2 text-xs text-ink">
          <span className="font-semibold text-brand">Instructions: </span>
          <span className="whitespace-pre-wrap break-words">{o.customer_note}</span>
        </div>
      )}
      {open && <ul className="text-sm space-y-2 border-t border-line pt-2">
        {o.docs.map((d) => (
          <li key={d.id} className="flex justify-between gap-3 items-center">
            <span className="min-w-0"><b className="block truncate">{d.name}</b>
              <span className="text-mute">{d.print_pages} pg · {d.settings.size} · {d.settings.color ? 'Colour' : 'B&W'} · {d.settings.duplex ? 'Double' : 'Single'} · {d.settings.copies}×{d.settings.range === 'custom' ? ` · pages ${d.settings.rangeText}` : ''}{['binding', 'stapling', 'lamination'].filter((k) => d.settings[k]).map((k) => ` · ${k}`)}{(Array.isArray(d.settings.customExtras) ? d.settings.customExtras : []).map((k) => ` · ${k.replace(/^custom_/, '').replace(/_[0-9a-f]{4}$/, '').replace(/_/g, ' ')}`)}</span></span>
            {d.available ? <a className="btn2 btn-sm shrink-0 flex items-center !border-blue-300 dark:!border-blue-500/40 !text-brand" href={`/api/admin/files/${d.id}`} target="_blank" rel="noreferrer">Open</a> : <span className="text-mute shrink-0 text-xs">Deleted</span>}
          </li>))}
        {o.note && <li className="text-red-600 dark:text-red-400">Cancel reason: {o.note}</li>}
      </ul>}
      <div className="flex gap-2 flex-wrap">
        {canAutoPrint && (
          <button className="btn flex-1 min-w-[9rem] !from-emerald-600 !to-teal-600 hover:!from-emerald-500 hover:!to-teal-500 !shadow-emerald-600/25" disabled={busy} onClick={() => onPrint(o)}>🖨️ Print Now</button>
        )}
        {next && <button className={`${canAutoPrint ? 'btn2' : 'btn'} flex-1 min-w-[9rem] ${o.status === 'ready' && !canAutoPrint ? '!from-emerald-600 !to-green-600 hover:!from-emerald-500 hover:!to-green-500 !shadow-emerald-600/25' : ''}`} disabled={busy} onClick={() => act(o, next[1])}>{next[0]}</button>}
        {open && <a className="btn2 btn-sm inline-flex items-center" href={`/dashboard/ticket/${o.id}`} target="_blank" rel="noreferrer">Print ticket</a>}
        {open && ACTIVE.includes(o.status) && <>
          {o.pay_status === 'pending' && <button className="btn2 btn-sm !border-emerald-300 dark:!border-emerald-500/40 !text-emerald-700 dark:!text-emerald-300" disabled={busy} onClick={() => act(o, { pay: 'paid' })}>Cash received</button>}
          {FLOW[o.status].includes('hold') && <button className="btn2 btn-sm !border-orange-300 dark:!border-orange-500/40 !text-orange-700 dark:!text-orange-300" disabled={busy} onClick={() => act(o, { status: 'hold' })}>Hold</button>}
          <button className="btn2 btn-sm !border-amber-300 dark:!border-amber-500/40 !text-amber-700 dark:!text-amber-300" disabled={busy} onClick={() => act(o, { urgent: !o.urgent })}>{o.urgent ? 'Remove priority' : '⭐ Urgent'}</button>
          <button className="btn2 btn-sm !border-red-300 dark:!border-red-500/40 !text-red-600 dark:!text-red-400" disabled={busy} onClick={() => onCancel(o)}>Cancel</button></>}
        {open && o.pay_status === 'paid' && o.status === 'cancelled' && <button className="btn2 btn-sm" disabled={busy} onClick={() => act(o, { pay: 'refunded' })}>Mark refunded</button>}
      </div>
    </article>
  );
}

function Bars({ data, fmt = (v) => v, labelEvery = 1 }) {
  const max = Math.max(1, ...data.map((d) => d.v));
  return (
    <div className="flex items-end gap-1 h-36">
      {data.map((d, i) => (
        <div key={d.k + i} className="flex-1 h-full flex flex-col justify-end items-center gap-1" title={`${d.k}: ${fmt(d.v)}`}>
          <div className="w-full bg-brand rounded-t transition-all" style={{ height: `${(d.v / max) * 85}%`, minHeight: d.v ? 3 : 0 }} />
          <span className="text-[10px] text-mute h-3">{i % labelEvery === 0 ? d.k : ''}</span>
        </div>))}
    </div>
  );
}

function Reports({ isOwner = true }) {
  const [r, setR] = useState(null);
  useEffect(() => { call('/api/admin/reports').then(setR); }, []);
  if (!r) return <p className="text-mute">Loading reports…</p>;
  if (!r.ok) return <p role="alert" className="card text-red-600 text-sm">{r.error || 'Could not load reports'}</p>;
  const total = r.colour + r.bw || 1;
  const peak = r.hours.indexOf(Math.max(...r.hours));
  const weekCash = r.days.reduce((s, d) => s + (d.cashRevenue || 0), 0);
  const weekOnline = r.days.reduce((s, d) => s + (d.onlineRevenue || 0), 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[['Orders today', r.today.orders], ['Revenue today', `Rs. ${r.today.revenue}`], ['Average order', `Rs. ${r.today.avg}`], ['Cancelled today', r.today.cancelled]].map(([l, v]) => <div key={l} className="card"><p className="text-sm text-mute">{l}</p><p className="text-2xl font-bold">{v}</p></div>)}
      </div>
      <div className="card">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <h3 className="font-semibold">Revenue received, last 7 days</h3>
          <p className="text-xs text-mute">Cash: <b className="text-ink">Rs. {weekCash}</b> · Online: <b className="text-ink">Rs. {weekOnline}</b></p>
        </div>
        <Bars data={r.days.map((d) => ({ k: d.date.slice(5), v: d.revenue }))} fmt={(v) => `Rs. ${v}`} />
      </div>
      <div className="card"><h3 className="font-semibold mb-1">Busiest hours (last 30 days)</h3>
        <p className="text-sm text-mute mb-3">{Math.max(...r.hours) ? `Peak time: ${peak}:00 to ${peak + 1}:00` : 'No orders yet'}</p><Bars data={r.hours.map((v, h) => ({ k: h, v }))} labelEvery={3} /></div>
      <div className="card space-y-2"><h3 className="font-semibold">Pages printed (last 30 days): {r.pages}</h3>
        <div className="h-4 rounded-full overflow-hidden flex bg-line"><div className="bg-slate-700" style={{ width: `${(r.bw / total) * 100}%` }} /><div className="bg-brand" style={{ width: `${(r.colour / total) * 100}%` }} /></div>
        <p className="text-sm text-mute">B&W {r.bw} · Colour {r.colour}</p></div>
      {isOwner && (
        <div className="card flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-sm">Export order history</h3>
            <p className="text-xs text-mute">Download a spreadsheet-safe CSV for accounting and reconciliation.</p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <a className="btn2 btn-sm inline-flex items-center" href="/api/admin/orders/export?days=30">Export CSV (30 days)</a>
            <a className="btn2 btn-sm inline-flex items-center" href="/api/admin/orders/export?days=all">Export all CSV</a>
          </div>
        </div>
      )}
    </div>
  );
}

function Pricing({ toast }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ label: '', value: '' });
  const [busy, setBusy] = useState(false);

  const load = () => {
    call('/api/admin/prices').then((d) => {
      if (!d.ok) { setErr(d.error || 'Could not load prices'); return; }
      setRows(Array.isArray(d.items) ? d.items : []);
    });
  };
  useEffect(() => { load(); }, []);
  if (err) return <p role="alert" className="card text-red-600 dark:text-red-400 text-sm">{err}</p>;
  if (!rows) return <p className="text-mute">Loading…</p>;

  const map = Object.fromEntries(rows.filter((r) => r.enabled).map((r) => [r.key, +r.value]));
  const ex = priceDoc(map, 20, { size: 'A4', color: false, duplex: true, copies: 1, range: 'all' });
  const set = (i, p) => setRows((a) => a.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function save() {
    setBusy(true);
    const r = await call('/api/admin/prices', 'PUT', rows);
    setBusy(false);
    toast(r.ok ? 'Prices saved ✓' : r.error || 'Could not save', !r.ok);
    if (r.ok) { setEditing(false); load(); }
  }

  async function createItem(e) {
    e.preventDefault();
    setBusy(true);
    const r = await call('/api/admin/prices', 'POST', { label: draft.label, value: Number(draft.value) });
    setBusy(false);
    if (!r.ok) { toast(r.error || 'Could not add item', true); return; }
    toast('Price item added ✓');
    setDraft({ label: '', value: '' });
    setCreating(false);
    load();
  }

  async function removeItem(p) {
    if (!confirm(`Delete "${p.label}"?`)) return;
    const r = await call('/api/admin/prices', 'DELETE', { key: p.key });
    toast(r.ok ? 'Item deleted' : (r.error || 'Could not delete'), !r.ok);
    if (r.ok) load();
  }

  return (
    <div className="space-y-4 max-w-2xl">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="font-bold text-lg">Price List</h2>
          <p className="text-xs text-mute">Toggle items ON/OFF, edit names & prices, or add custom services.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn2 btn-sm" onClick={() => setEditing(!editing)}>
            {editing ? 'Done editing' : '✏️ Edit names'}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setCreating(!creating)}>
            {creating ? 'Close' : '+ Create'}
          </button>
        </div>
      </div>

      {creating && (
        <form onSubmit={createItem} className="card space-y-3 border-brand/40">
          <p className="font-semibold text-sm">Add new extra / finishing item</p>
          <div className="grid sm:grid-cols-[1fr_7rem] gap-2.5">
            <input
              className="inp !min-h-11 text-sm"
              placeholder="e.g. Hard cover binding, Plastic folder"
              maxLength={60}
              value={draft.label}
              onChange={(e) => setDraft({ ...draft, label: e.target.value })}
              required
            />
            <input
              className="inp !min-h-11 text-sm text-right"
              type="number"
              inputMode="decimal"
              min="0"
              placeholder="Rs."
              value={draft.value}
              onChange={(e) => setDraft({ ...draft, value: e.target.value })}
              required
            />
          </div>
          <p className="text-[11px] text-mute">Customers can select custom items under Finishing / Extras (charged per copy).</p>
          <button className="btn btn-sm w-full sm:w-auto" disabled={busy}>{busy ? 'Adding…' : 'Add to price list'}</button>
        </form>
      )}

      <div className="card space-y-3">
        {rows.map((p, i) => {
          const isCustom = p.key.startsWith('custom_');
          return (
            <div key={p.key} className="flex items-center gap-2.5">
              {editing ? (
                <input
                  aria-label={`Edit name for ${p.key}`}
                  className="inp !min-h-10 text-sm flex-1"
                  maxLength={60}
                  value={p.label}
                  onChange={(e) => set(i, { label: e.target.value })}
                />
              ) : (
                <div className="flex-1 min-w-0">
                  <span className={`text-sm block truncate ${p.enabled ? '' : 'text-mute line-through'}`}>{p.label}</span>
                  {isCustom && <span className="text-[10px] uppercase tracking-wider font-semibold text-brand">Custom extra (per copy)</span>}
                </div>
              )}
              <input aria-label={p.label} className="inp !w-24 !min-h-10 text-right text-sm" type="number" inputMode="decimal" min="0" value={p.value} onChange={(e) => set(i, { value: e.target.value })} />
              <button role="switch" aria-checked={!!p.enabled} aria-label={`${p.label} available`} onClick={() => set(i, { enabled: p.enabled ? 0 : 1 })} className={`w-12 h-7 rounded-full p-0.5 transition shrink-0 ${p.enabled ? 'bg-brand' : 'bg-line'}`}><span className={`block w-6 h-6 rounded-full bg-white shadow transition ${p.enabled ? 'translate-x-5' : ''}`} /></button>
              {isCustom && (
                <button type="button" aria-label={`Delete ${p.label}`} onClick={() => removeItem(p)} className="w-9 h-9 rounded-lg text-mute hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/15 grid place-items-center shrink-0">✕</button>
              )}
            </div>
          );
        })}
      </div>
      <div className="card text-sm bg-blue-50/80 dark:bg-blue-500/15 border-blue-200 dark:border-blue-400/30">Example: 20 pages, A4, B&W, double-sided = <b>{ex.error ? 'n/a' : `Rs. ${ex.price}`}</b></div>
      <button className="btn w-full md:w-auto" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
    </div>
  );
}

function StaffCard({ toast }) {
  const [staff, setStaff] = useState(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [resetFor, setResetFor] = useState(null);
  const [resetPw, setResetPw] = useState('');

  const load = () => call('/api/admin/staff').then((r) => { if (r.ok) setStaff(r.staff || []); });
  useEffect(() => { load(); }, []);

  async function addStaff(e) {
    e.preventDefault();
    setBusy(true);
    const r = await call('/api/admin/staff', 'POST', f);
    setBusy(false);
    if (!r.ok) { toast(r.error || 'Could not add staff', true); return; }
    toast('Staff account created ✓');
    setF({ name: '', email: '', password: '' });
    setAdding(false);
    load();
  }

  async function toggleActive(u) {
    const r = await call('/api/admin/staff', 'PATCH', { id: u.id, active: !u.active });
    toast(r.ok ? (u.active ? `${u.name} disabled` : `${u.name} enabled ✓`) : (r.error || 'Update failed'), !r.ok);
    load();
  }

  async function submitReset(e) {
    e.preventDefault();
    const r = await call('/api/admin/staff', 'PATCH', { id: resetFor.id, password: resetPw });
    toast(r.ok ? `Password reset for ${resetFor.name} ✓` : (r.error || 'Could not reset password'), !r.ok);
    if (r.ok) { setResetFor(null); setResetPw(''); load(); }
  }

  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">Staff accounts</h3>
          <p className="text-xs text-mute">Staff can manage orders and print files, but cannot change prices or settings.</p>
        </div>
        <button type="button" className="btn2 btn-sm shrink-0" onClick={() => setAdding(!adding)}>
          {adding ? 'Close' : '+ Add staff'}
        </button>
      </div>

      {adding && (
        <form onSubmit={addStaff} className="rounded-xl bg-bg p-3 space-y-2.5 border border-line">
          <input className="inp !min-h-10 text-sm" placeholder="Staff name" maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          <input className="inp !min-h-10 text-sm" type="email" placeholder="Staff email" maxLength={100} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
          <input className="inp !min-h-10 text-sm" type="password" placeholder="Temporary password (8+ chars)" minLength={8} maxLength={100} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
          <button className="btn btn-sm w-full" disabled={busy}>{busy ? 'Creating…' : 'Create staff account'}</button>
        </form>
      )}

      {!staff ? (
        <p className="text-xs text-mute">Loading team…</p>
      ) : (
        <ul className="divide-y divide-line/60 text-sm">
          {staff.map((u) => (
            <li key={u.id} className="py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <b className="truncate">{u.name}</b>
                  <span className={`pill ${u.role === 'owner' ? 'bg-blue-50 text-brand' : 'bg-slate-100 text-slate-700'}`}>{u.role}</span>
                  {!u.active && <span className="pill bg-red-100 text-red-700">Disabled</span>}
                </div>
                <p className="text-xs text-mute truncate">{u.email}</p>
              </div>
              {u.role !== 'owner' && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button type="button" className="btn2 btn-sm !px-2.5 !min-h-8 text-xs" onClick={() => { setResetFor(u); setResetPw(''); }}>Reset PW</button>
                  <button type="button" className={`btn2 btn-sm !px-2.5 !min-h-8 text-xs ${u.active ? 'text-red-600' : 'text-green-700'}`} onClick={() => toggleActive(u)}>
                    {u.active ? 'Disable' : 'Enable'}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {resetFor && (
        <Sheet title={`Reset password for ${resetFor.name}`} onClose={() => setResetFor(null)}>
          <form onSubmit={submitReset} className="space-y-3">
            <p className="text-sm text-mute">This immediately signs {resetFor.email} out of all devices.</p>
            <input className="inp" type="password" placeholder="New password (8+ characters)" minLength={8} maxLength={100} value={resetPw} onChange={(e) => setResetPw(e.target.value)} required />
            <div className="flex gap-2">
              <button type="button" className="btn2 flex-1" onClick={() => setResetFor(null)}>Cancel</button>
              <button className="btn flex-1">Reset password</button>
            </div>
          </form>
        </Sheet>
      )}
    </div>
  );
}

function PrintAgentCard({ toast }) {
  const [ag, setAg] = useState(null);
  const [newToken, setNewToken] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => call('/api/admin/agent').then((r) => { if (r.ok) setAg(r); });
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 5000);
    return () => clearInterval(t);
  }, []);

  if (!ag) return <div className="card text-xs text-mute">Loading Print Agent…</div>;

  const setMap = (k, v) => setAg((p) => ({ ...p, printerMap: { ...(p.printerMap || {}), [k]: v } }));

  async function genToken() {
    setBusy(true);
    const r = await call('/api/admin/agent', 'POST');
    setBusy(false);
    if (!r.ok) { toast(r.error || 'Could not generate token', true); return; }
    setNewToken(r.token);
    toast('Pairing token generated ✓');
    load();
  }

  async function saveConfig(nextAuto = ag.autoPrint, nextMap = ag.printerMap) {
    setBusy(true);
    const r = await call('/api/admin/agent', 'PUT', { autoPrint: nextAuto, printerMap: nextMap });
    setBusy(false);
    toast(r.ok ? 'Print Agent settings saved ✓' : (r.error || 'Save failed'), !r.ok);
    load();
  }

  async function revoke() {
    if (!confirm('Disconnect Print Agent? You can re-pair anytime.')) return;
    const r = await call('/api/admin/agent', 'DELETE');
    if (r.ok) { setNewToken(''); toast('Print Agent disconnected'); load(); }
  }

  const printers = ag.printers || [];

  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">1-Click Print Agent</h3>
          <p className="text-xs text-mute">Print directly to your Windows printers without Ctrl+P.</p>
        </div>
        <span className={`pill shrink-0 ${ag.online ? 'bg-green-100 text-green-700' : ag.paired ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
          {ag.online ? '● Online' : ag.paired ? '○ Offline' : 'Not paired'}
        </span>
      </div>

      <div className="flex items-center justify-between gap-3 pt-1">
        <div>
          <p className="font-semibold text-sm">1-Click Auto Print mode</p>
          <p className="text-xs text-mute">Turn OFF anytime to switch back to manual Open → Ctrl+P</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!!ag.autoPrint}
          aria-label="1-Click Auto Print mode"
          disabled={busy}
          onClick={() => { const v = !ag.autoPrint; setAg((p) => ({ ...p, autoPrint: v })); saveConfig(v, ag.printerMap); }}
          className={`w-12 h-7 rounded-full p-0.5 transition shrink-0 ${ag.autoPrint ? 'bg-brand' : 'bg-line'}`}
        >
          <span className={`block w-6 h-6 rounded-full bg-white transition ${ag.autoPrint ? 'translate-x-5' : ''}`} />
        </button>
      </div>

      <div className="flex gap-2 flex-wrap">
        <button type="button" className="btn2 btn-sm flex-1" disabled={busy} onClick={genToken}>
          {ag.paired ? 'Regenerate Pairing Token' : 'Generate Pairing Token'}
        </button>
        {ag.paired && (
          <button type="button" className="btn2 btn-sm text-red-600" disabled={busy} onClick={revoke}>Disconnect</button>
        )}
      </div>

      {newToken && (
        <div className="rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-400/30 p-3 space-y-1.5">
          <p className="text-xs font-semibold text-brand">Copy this token once into agent/install-windows.bat:</p>
          <div className="flex items-center gap-2">
            <code className="text-xs font-mono break-all flex-1 bg-surface text-ink px-2 py-1.5 rounded-lg border border-line">{newToken}</code>
            <button type="button" className="btn2 btn-sm shrink-0" onClick={() => { navigator.clipboard?.writeText(newToken); toast('Token copied ✓'); }}>Copy</button>
          </div>
        </div>
      )}

      {ag.paired && (
        <div className="space-y-2.5 border-t border-line pt-3">
          <p className="lbl !mb-0">Printer Allocation ({printers.length} detected)</p>
          {[['default', 'Default / Dedicated printer'], ['bw_a4', 'A4 Black & White'], ['color_a4', 'A4 Colour'], ['a3', 'A3 Printer']].map(([k, label]) => (
            <div key={k}>
              <label className="text-xs text-mute block mb-1" htmlFor={`pm_${k}`}>{label}</label>
              {printers.length > 0 ? (
                <select id={`pm_${k}`} className="inp !min-h-10 text-sm" value={ag.printerMap?.[k] || ''} onChange={(e) => setMap(k, e.target.value)}>
                  <option value="">{k === 'default' ? 'OS Default Printer' : 'Use Default Printer'}</option>
                  {printers.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              ) : (
                <input id={`pm_${k}`} className="inp !min-h-10 text-sm" placeholder="Start Print Agent on PC to auto-detect" value={ag.printerMap?.[k] || ''} onChange={(e) => setMap(k, e.target.value)} />
              )}
            </div>
          ))}
          <button type="button" className="btn btn-sm w-full" disabled={busy} onClick={() => saveConfig(ag.autoPrint, ag.printerMap)}>Save printer mapping</button>
        </div>
      )}

      {ag.jobs?.length > 0 && (
        <div className="border-t border-line pt-2.5 space-y-1">
          <p className="lbl !mb-1">Recent print jobs</p>
          <ul className="text-xs space-y-1 max-h-36 overflow-y-auto">
            {ag.jobs.slice(0, 6).map((j) => (
              <li key={j.id} className="flex justify-between gap-2">
                <span className="truncate"><b>{j.order_no}</b> · {j.file_name}</span>
                <span className={`shrink-0 font-semibold ${j.status === 'done' ? 'text-green-700' : j.status === 'failed' ? 'text-red-600' : 'text-brand'}`}>
                  {j.status}{j.error ? `: ${j.error}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Settings({ toast, onSignOut }) {
  const [d, setD] = useState(null); const [pw, setPw] = useState({ current: '', next: '' });
  const load = () => call('/api/admin/shop').then(setD);
  useEffect(() => { load(); }, []);
  if (!d) return <p className="text-mute">Loading…</p>;
  if (!d.ok) return <p role="alert" className="card text-red-600 text-sm">{d.error || 'Could not load shop settings'}</p>;
  const s = d.shop, set = (p) => setD({ ...d, shop: { ...s, ...p } });
  const isOwner = d.user?.role === 'owner';
  const url = `${location.origin}/s/${s.slug}`;
  const providerReady = d.configuredProviders ? d.configuredProviders[s.payment_provider || 'sandbox'] : true;
  async function save() { const r = await call('/api/admin/shop', 'PUT', s); toast(r.ok ? 'Shop saved ✓' : r.error, !r.ok); load(); }
  async function changePw() { const r = await call('/api/admin/password', 'POST', pw); toast(r.ok ? 'Password changed ✓' : r.error, !r.ok); if (r.ok) setPw({ current: '', next: '' }); }
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <div className="space-y-4">
        {isOwner && (
          <div className="card space-y-3"><h3 className="font-semibold">Shop details</h3>
            {[['name', 'Shop name'], ['address', 'Address'], ['hours', 'Opening hours']].map(([k, l]) => <div key={k}><label className="lbl block" htmlFor={k}>{l}</label><input id={k} className="inp" value={s[k]} onChange={(e) => set({ [k]: e.target.value })} /></div>)}
            <div className="grid grid-cols-2 gap-3">
              <div><label className="lbl block" htmlFor="mpo">Minutes per order</label><input id="mpo" className="inp" type="number" min="1" max="60" value={s.minutes_per_order} onChange={(e) => set({ minutes_per_order: e.target.value })} /></div>
              <div><label className="lbl block" htmlFor="ret">Delete files after (hours)</label><input id="ret" className="inp" type="number" min="1" max="720" value={s.retention_hours} onChange={(e) => set({ retention_hours: e.target.value })} /></div></div>
            <div className="border-t border-line pt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-sm">Accept online payments</p>
                  <p className="text-xs text-mute">Cash at counter always stays available</p>
                </div>
                <button type="button" role="switch" aria-checked={!!s.online_payments} aria-label="Accept online payments" onClick={() => set({ online_payments: s.online_payments ? 0 : 1 })} className={`w-12 h-7 rounded-full p-0.5 transition shrink-0 ${s.online_payments ? 'bg-brand' : 'bg-line'}`}>
                  <span className={`block w-6 h-6 rounded-full bg-white transition ${s.online_payments ? 'translate-x-5' : ''}`} />
                </button>
              </div>
              {!!s.online_payments && (
                <div>
                  <label className="lbl block" htmlFor="payprov">Payment gateway</label>
                  <select id="payprov" className="inp" value={s.payment_provider || 'sandbox'} onChange={(e) => set({ payment_provider: e.target.value })}>
                    <option value="sandbox">Local Sandbox (Testing)</option>
                    <option value="easypaisa">Easypaisa</option>
                    <option value="jazzcash">JazzCash</option>
                  </select>
                  {!providerReady && (
                    <p className="text-xs text-amber-700 mt-1">Server credentials for this gateway are not set yet in environment variables. Switch to Local Sandbox to test locally.</p>
                  )}
                </div>
              )}
            </div>
            <button className="btn w-full" onClick={save}>Save shop</button></div>
        )}
        {isOwner && <PrintAgentCard toast={toast} />}
        {isOwner && <StaffCard toast={toast} />}
        <div className="card space-y-3"><h3 className="font-semibold">Account & password</h3>
          <input className="inp" type="password" autoComplete="current-password" placeholder="Current password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          <input className="inp" type="password" autoComplete="new-password" placeholder="New password (8+ characters)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <button className="btn2 w-full" onClick={changePw}>Update password</button>
          <p className="text-xs text-mute">Signed in as {d.user.email} ({d.user.role}). Changing your password signs out all other devices.</p>
          <button className="btn2 w-full text-red-600" onClick={onSignOut}>Sign out</button></div>
      </div>
      <div className="space-y-4">
        <div className="card text-center space-y-2 poster"><h3 className="font-bold text-lg">{s.name}</h3>
          <img src={`/api/qr?slug=${s.slug}`} alt="QR code for your shop" className="mx-auto w-56 h-56 bg-white p-2 rounded-2xl shadow-sm" />
          <p className="font-semibold">Skip the queue. Scan. Upload. Pay. Print.</p><p className="text-xs text-mute break-all">{url}</p></div>
        <div className="flex gap-2"><button className="btn2 flex-1" onClick={() => { navigator.clipboard?.writeText(url); toast('Link copied ✓'); }}>Copy link</button><button className="btn flex-1" onClick={() => window.print()}>Print poster</button></div>
        {isOwner && (
          <div className="card"><h3 className="font-semibold mb-2">Activity log</h3>
            <ul className="text-sm space-y-1.5 max-h-72 overflow-y-auto">{d.audit.map((a, i) => <li key={i} className="flex justify-between gap-2"><span className="min-w-0"><b>{a.action}</b> <span className="text-mute break-words">{a.detail}</span></span><span className="text-xs text-mute shrink-0">{parseDb(a.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></li>)}</ul></div>
        )}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [authed, setAuthed] = useState(null);
  const [data, setData] = useState({
    orders: [],
    hasMore: false,
    shop: { name: '', accepting: 1 },
    agent: { paired: false, online: false, autoPrint: false },
    user: null,
    stats: { counts: { active: 0, submitted: 0, printing: 0, ready: 0, hold: 0, done: 0, all: 0 }, todayCash: 0, maxId: 0 },
  });
  const [view, setView] = useState('orders');
  const [filter, setFilter] = useState('active');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [toastMsg, setToastMsg] = useState(null);
  const [cancelFor, setCancelFor] = useState(null);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [welcomeMode, setWelcomeMode] = useState(null);
  const lastId = useRef(null); const audio = useRef(null); const pagedRef = useRef(false);

  useEffect(() => {
    try {
      const sp = new URLSearchParams(location.search);
      if (sp.get('welcome') === '1') {
        setWelcomeMode('new');
        history.replaceState(null, '', '/dashboard');
      }
    } catch {}
  }, []);

  const toast = (m, bad) => { setToastMsg({ m, bad }); setTimeout(() => setToastMsg(null), 2600); };
  const beep = () => {
    try { const a = audio.current; if (!a) return; const o = a.createOscillator(), g = a.createGain(); o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.value = 0.15; o.start(); o.stop(a.currentTime + 0.18); } catch {}
  };
  useEffect(() => { const f = () => { audio.current ||= new (window.AudioContext || window.webkitAudioContext)(); }; window.addEventListener('pointerdown', f, { once: true }); return () => window.removeEventListener('pointerdown', f); }, []);
  useEffect(() => { const t = setTimeout(() => setDebouncedQ(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { pagedRef.current = false; }, [filter, debouncedQ]);

  const load = useCallback(async () => {
    const r = await call(`/api/admin/orders?filter=${encodeURIComponent(filter)}&q=${encodeURIComponent(debouncedQ)}&limit=50&offset=0`);
    if (r.code === 401) return setAuthed(false);
    if (!r.ok) return;
    setAuthed(true);
    setData((prev) => {
      if (!pagedRef.current) return r;
      const topIds = new Set(r.orders.map((o) => o.id));
      const tail = prev.orders.filter((o) => !topIds.has(o.id));
      return { ...r, orders: [...r.orders, ...tail], hasMore: prev.hasMore };
    });
    const max = r.stats?.maxId ?? r.orders.reduce((m, o) => Math.max(m, o.id), 0);
    if (lastId.current !== null && max > lastId.current) { beep(); try { navigator.vibrate?.([120, 60, 120]); } catch {} toast('New order received 🖨️'); }
    lastId.current = max;
  }, [filter, debouncedQ]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 4000); return () => clearInterval(t); }, [load]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const r = await call(`/api/admin/orders?filter=${encodeURIComponent(filter)}&q=${encodeURIComponent(debouncedQ)}&limit=50&offset=${data.orders.length}`);
      if (!r.ok) { toast(r.error || 'Could not load more orders', true); return; }
      pagedRef.current = true;
      setData((prev) => {
        const seen = new Set(prev.orders.map((o) => o.id));
        const extra = r.orders.filter((o) => !seen.has(o.id));
        return { ...r, orders: [...prev.orders, ...extra] };
      });
    } finally {
      setLoadingMore(false);
    }
  }

  const counts = data.stats?.counts || {};
  const newCount = counts.submitted ?? 0;
  const isOwner = !data.user || data.user.role === 'owner';
  const navItems = isOwner ? NAV : NAV.filter(([k]) => k !== 'pricing');
  useEffect(() => { document.title = newCount ? `(${newCount}) New orders · PrintFlow` : 'PrintFlow Dashboard'; }, [newCount]);
  useEffect(() => { if (!isOwner && view === 'pricing') setView('orders'); }, [isOwner, view]);

  async function act(o, body) {
    setBusyId(o.id);
    try {
      const r = await call('/api/admin/orders', 'PATCH', { id: o.id, ...body });
      if (!r.ok) toast(r.error || 'Action failed', true); else if (body.status) { try { navigator.vibrate?.(15); } catch {} toast(`${o.order_no}: ${LABEL[body.status]} ✓`); }
      await load();
    } finally {
      setBusyId(null);
    }
  }
  async function printOrder(o) {
    setBusyId(o.id);
    try {
      const r = await call(`/api/admin/orders/${o.id}/print`, 'POST', {});
      if (!r.ok) toast(r.error || 'Could not send to printer', true);
      else toast(`Sent ${r.count} file(s) of ${o.order_no} to printer 🖨️`);
      await load();
    } finally {
      setBusyId(null);
    }
  }
  async function toggleAccepting() {
    const accepting = !data.shop.accepting;
    setData((prev) => ({ ...prev, shop: { ...prev.shop, accepting: accepting ? 1 : 0 } }));
    const r = await call('/api/admin/shop', 'PUT', { accepting });
    toast(accepting ? 'Now accepting orders' : 'Orders paused: customers see "Closed"', !r.ok); load();
  }
  async function signOut() { await call('/api/auth', 'DELETE'); setAuthed(false); setWelcomeMode(null); }

  if (authed === null) return <p className="p-6 text-mute">Loading…</p>;
  if (!authed) return <Login onOk={() => { setWelcomeMode('signin'); load(); }} />;

  const shown = data.orders;
  const FILTERS = [['active', 'Active'], ['submitted', 'New'], ['printing', 'Printing'], ['ready', 'Ready'], ['hold', 'On hold'], ['done', 'Done'], ['all', 'All']];
  const todayCash = data.stats?.todayCash ?? 0;

  return (
    <div className="min-h-screen md:pl-56">
      <aside className="hidden md:flex fixed inset-y-0 left-0 w-56 flex-col bg-surface/70 dark:bg-surface/60 backdrop-blur-xl border-r border-white/60 dark:border-white/10 p-3 gap-1 no-print">
        <div className="flex items-center gap-2.5 px-3 py-3">
          <img src="/logo.svg" alt="PrintFlow" className="w-8 h-8 rounded-lg shadow-sm shrink-0" />
          <p className="text-xl font-bold text-brand">PrintFlow</p>
        </div>
        {navItems.map(([k, icon, l]) => <button key={k} onClick={() => setView(k)} className={`flex items-center gap-3 min-h-11 px-3 rounded-xl text-left font-medium transition ${view === k ? 'bg-blue-600/15 dark:bg-blue-500/25 text-brand shadow-sm' : 'hover:bg-bg/70 text-ink'}`}><span>{icon}</span>{l}{k === 'orders' && newCount > 0 && <span className="ml-auto pill bg-red-600 text-white">{newCount}</span>}</button>)}
        {data.user && (
          <div className="mt-auto px-3 py-2 text-xs text-mute border-t border-line/70">
            <p className="font-semibold text-ink truncate">{data.user.name}</p>
            <span className="pill bg-bg/80 text-mute mt-1 capitalize">{data.user.role}</span>
          </div>
        )}
      </aside>
      <header className="sticky top-0 z-30 bg-surface/70 dark:bg-surface/65 backdrop-blur-xl border-b border-white/60 dark:border-white/10 px-4 h-14 flex items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2 min-w-0">
          <img src="/logo.svg" alt="PrintFlow" className="w-7 h-7 rounded-lg md:hidden shrink-0" />
          <h1 className="font-bold truncate">{data.shop.name || 'Dashboard'}</h1>
          {data.user?.role === 'staff' && <span className="pill bg-bg text-mute shrink-0">Staff</span>}
          {data.agent?.autoPrint && (
            <span className={`pill shrink-0 ${data.agent.online ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'}`}>
              {data.agent.online ? '● Printer Ready' : '○ Printer Offline'}
            </span>
          )}
        </div>
        <button role="switch" aria-checked={!!data.shop.accepting} onClick={toggleAccepting} className="flex items-center gap-2 text-sm font-medium min-h-10 shrink-0">
          <span className={data.shop.accepting ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>{data.shop.accepting ? 'Accepting' : 'Paused'}</span>
          <span className={`w-12 h-7 rounded-full p-0.5 transition ${data.shop.accepting ? 'bg-emerald-500' : 'bg-line'}`}><span className={`block w-6 h-6 rounded-full bg-white shadow transition ${data.shop.accepting ? 'translate-x-5' : ''}`} /></span></button>
      </header>

      <main className="p-4 pb-28 md:pb-8 max-w-5xl mx-auto space-y-4">
        {welcomeMode && (
          <div className="slide-up rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md shadow-blue-600/20">
            <div className="space-y-0.5">
              <p className="font-bold text-base">
                {welcomeMode === 'new'
                  ? `Welcome to PrintFlow, ${data.user?.name || 'Shop Owner'}! 🎉`
                  : `Welcome back, ${data.user?.name || 'Shopkeeper'}!`}
              </p>
              <p className="text-xs text-blue-100">
                {welcomeMode === 'new'
                  ? `${data.shop.name || 'Your shop'} is live! Print your QR poster for the counter and check your paper rates.`
                  : `${data.shop.name || 'Your shop'} is ready to receive orders.`}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {welcomeMode === 'new' && isOwner && (
                <>
                  <button type="button" className="min-h-9 px-3 rounded-lg bg-white text-blue-700 text-xs font-bold" onClick={() => { setView('settings'); setWelcomeMode(null); }}>Print QR Poster</button>
                  <button type="button" className="min-h-9 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold" onClick={() => { setView('pricing'); setWelcomeMode(null); }}>Set Prices</button>
                </>
              )}
              <button type="button" aria-label="Dismiss welcome" className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 grid place-items-center text-sm" onClick={() => setWelcomeMode(null)}>✕</button>
            </div>
          </div>
        )}
        {view === 'orders' && <>
          <div className="flex gap-3 overflow-x-auto -mx-4 px-4 pb-1 md:grid md:grid-cols-4 md:mx-0 md:px-0">
            <div className="card shrink-0 min-w-[8rem] border-t-4 border-t-amber-500">
              <p className="text-xs font-semibold uppercase tracking-wider text-mute">New</p>
              <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-0.5">{counts.submitted ?? 0}</p>
            </div>
            <div className="card shrink-0 min-w-[8rem] border-t-4 border-t-indigo-500">
              <p className="text-xs font-semibold uppercase tracking-wider text-mute">Printing</p>
              <p className="text-2xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-0.5">{counts.printing ?? 0}</p>
            </div>
            <div className="card shrink-0 min-w-[8rem] border-t-4 border-t-emerald-500">
              <p className="text-xs font-semibold uppercase tracking-wider text-mute">Ready</p>
              <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">{counts.ready ?? 0}</p>
            </div>
            <div className="rounded-2xl p-4 shrink-0 min-w-[9.5rem] bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-600/20">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-100">Revenue today</p>
              <p className="text-2xl font-extrabold mt-0.5">Rs. {todayCash}</p>
            </div>
          </div>
          <input className="inp" type="search" placeholder="Search order number or phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search orders" />
          <div className="flex gap-2 overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0 pb-1">
            {FILTERS.map(([k, l]) => <button key={k} onClick={() => setFilter(k)} className={`shrink-0 min-h-10 px-4 rounded-full text-sm font-semibold border transition ${filter === k ? 'bg-brand text-white border-brand shadow-sm shadow-blue-600/20' : 'bg-surface text-ink border-line hover:bg-bg'}`}>{l} <span className="opacity-70">{counts[k] ?? 0}</span></button>)}
          </div>
          {shown.length === 0 && <div className="card text-center text-mute py-12">{counts.all ? 'No orders match this filter.' : 'No orders yet. Scan your shop QR code with a phone and place a test order.'}</div>}
          <div className="grid lg:grid-cols-2 gap-3 items-start">{shown.map((o) => <OrderCard key={o.id} o={o} act={act} onPrint={printOrder} agent={data.agent} busy={busyId === o.id} onCancel={(x) => { setCancelFor(x); setReason(''); }} />)}</div>
          {data.hasMore && <div className="text-center"><button className="btn2" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more orders'}</button></div>}
        </>}
        {view === 'reports' && <Reports isOwner={isOwner} />}
        {view === 'pricing' && isOwner && <Pricing toast={toast} />}
        {view === 'settings' && <Settings toast={toast} onSignOut={signOut} />}
      </main>

      <nav className={`md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/75 dark:bg-surface/70 backdrop-blur-xl border-t border-white/60 dark:border-white/10 grid ${isOwner ? 'grid-cols-4' : 'grid-cols-3'} pb-[env(safe-area-inset-bottom)] no-print`} aria-label="Main">
        {navItems.map(([k, icon, l]) => <button key={k} onClick={() => setView(k)} className={`relative flex flex-col items-center justify-center min-h-14 text-xs font-semibold transition ${view === k ? 'text-brand' : 'text-mute'}`}><span className="text-xl">{icon}</span>{l}{k === 'orders' && newCount > 0 && <span className="absolute top-1 right-[22%] pill bg-red-600 text-white !px-1.5">{newCount}</span>}</button>)}
      </nav>

      {cancelFor && <Sheet title={`Cancel ${cancelFor.order_no}?`} onClose={() => setCancelFor(null)}>
        <p className="text-sm text-mute">The customer will see the reason. Their files are deleted right away.</p>
        <div className="flex gap-2 flex-wrap">{['Unreadable file', 'Wrong settings', 'Not paid', 'Customer asked'].map((r) => <button key={r} className="btn2 btn-sm" onClick={() => setReason(r)}>{r}</button>)}</div>
        <input className="inp" placeholder="Reason (optional)" maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="flex gap-2"><button className="btn2 flex-1" onClick={() => setCancelFor(null)}>Keep order</button>
          <button className="btn flex-1 !from-red-600 !to-rose-600 hover:!from-red-500 hover:!to-rose-500 !shadow-red-600/25" onClick={() => { act(cancelFor, { status: 'cancelled', note: reason }); setCancelFor(null); }}>Cancel order</button></div>
      </Sheet>}
      {toastMsg && <div role="status" className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 slide-up px-4 py-2 rounded-xl text-sm font-semibold text-white shadow-lg ${toastMsg.bad ? 'bg-red-600' : 'bg-slate-900 dark:bg-blue-600'}`}>{toastMsg.m}</div>}
    </div>
  );
}
