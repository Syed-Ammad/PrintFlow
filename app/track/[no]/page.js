'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

const STEPS = [['submitted', 'Order received'], ['approved', 'Approved, in queue'], ['printing', 'Printing'], ['ready', 'Ready for collection'], ['collected', 'Collected']];

export default function Track({ params }) {
  const [d, setD] = useState(null);
  const [perm, setPerm] = useState('unsupported');
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState('');
  const [payBusy, setPayBusy] = useState(false);
  const [payErr, setPayErr] = useState('');
  const prev = useRef(null);

  const load = useCallback(async (manual = false) => {
    const t = new URLSearchParams(location.search).get('t') || '';
    if (manual) setRefreshing(true);
    try {
      const r = await fetch(`/api/orders/${params.no}?t=${encodeURIComponent(t)}`);
      const j = await r.json();
      if (!r.ok) { setD({ error: true }); return; }
      setD(j);
      setUpdatedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      const s = j.order.status;
      if (prev.current && prev.current !== s && s === 'ready') {
        try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch {}
        if ('Notification' in window && Notification.permission === 'granted') new Notification('Your prints are ready', { body: `${j.order.order_no} at ${j.order.shop_name}` });
      }
      prev.current = s;
    } catch {
    } finally {
      if (manual) setRefreshing(false);
    }
  }, [params.no]);

  async function startOnlinePay() {
    setPayBusy(true);
    setPayErr('');
    try {
      const token = new URLSearchParams(location.search).get('t') || '';
      const r = await fetch('/api/payments/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNo: params.no, token }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.checkoutUrl) {
        setPayErr(j.error || 'Could not start online payment');
        setPayBusy(false);
        return;
      }
      location.assign(j.checkoutUrl);
    } catch {
      setPayErr('Network problem. Please try again.');
      setPayBusy(false);
    }
  }

  useEffect(() => {
    if ('Notification' in window) setPerm(Notification.permission);
    load();
    const i = setInterval(() => { if (!document.hidden) load(); }, 4000);
    return () => clearInterval(i);
  }, [load]);

  if (!d) return <main className="max-w-md mx-auto p-4 space-y-3"><div className="card h-24 animate-pulse bg-slate-100" /><div className="card h-52 animate-pulse bg-slate-100" /></main>;
  if (d.error) return <main className="p-6 max-w-md mx-auto"><div className="card text-center space-y-2"><p className="font-semibold">Order not found</p><p className="text-sm text-mute">Please open the tracking link you received after ordering.</p></div></main>;

  const { order: o } = d;
  const idx = STEPS.findIndex(([k]) => k === o.status);
  const isHold = o.status === 'hold';
  const stepIdx = isHold ? 1 : idx;
  const live = !['collected', 'cancelled'].includes(o.status);
  const methodLabel = o.payment_method === 'easypaisa' ? 'Easypaisa' : o.payment_method === 'jazzcash' ? 'JazzCash' : o.payment_method === 'sandbox' ? 'Online (Sandbox)' : 'Cash';

  return (
    <main className="max-w-md mx-auto p-4 pb-10 space-y-3">
      <div className="card space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-mute truncate">{o.shop_name}</p>
          <div className="flex items-center gap-2 shrink-0">
            {live && (
              <span className="pill bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live
              </span>
            )}
            <button type="button" onClick={() => load(true)} disabled={refreshing} className="text-xs font-semibold text-brand px-2 py-1 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-500/20 disabled:opacity-50">
              {refreshing ? 'Updating…' : 'Refresh'}
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-bold tracking-tight">{o.order_no}</h1>
          <button type="button" onClick={() => { navigator.clipboard?.writeText(o.order_no); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="text-xs font-semibold text-mute hover:text-ink px-2 py-1 rounded-lg border border-line">
            {copied ? 'Copied ✓' : 'Copy'}
          </button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className={`pill ${o.pay_status === 'paid' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : o.pay_status === 'refunded' ? 'bg-slate-100 text-slate-600 dark:bg-slate-700/60 dark:text-slate-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'}`}>
            {o.pay_status === 'paid' ? `Paid · ${methodLabel}` : o.pay_status === 'refunded' ? 'Refunded' : `Pay Rs. ${o.total} at counter`}
          </span>
          {updatedAt && <span className="text-[11px] text-mute">Updated {updatedAt}</span>}
        </div>
        {live && o.pay_status === 'pending' && o.online_payments && (
          <div className="pt-1 space-y-1.5">
            <button type="button" className="btn w-full" disabled={payBusy} onClick={startOnlinePay}>
              {payBusy ? 'Opening payment…' : `Pay Rs. ${o.total} online now`}
            </button>
            {payErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{payErr}</p>}
          </div>
        )}
      </div>

      {o.status === 'ready' && <div className="pop rounded-2xl bg-gradient-to-r from-emerald-600 to-green-600 text-white p-4 font-semibold text-center text-base shadow-sm">Your order is ready for collection</div>}
      {isHold && <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/30 text-amber-800 dark:text-amber-200 p-4 text-sm font-medium">Your order is temporarily on hold. The shop will resume it shortly.</div>}
      {o.status === 'cancelled' ? (
        <div className="card border-red-200 dark:border-red-500/40 bg-red-50/40 dark:bg-red-500/10 text-red-700 dark:text-red-300">
          <p className="font-semibold">This order was cancelled.</p>
          {o.note && <p className="text-sm mt-1">Reason: {o.note}</p>}
        </div>
      ) : (
        <ol className="card space-y-4">
          {STEPS.map(([k, label], i) => {
            const doneStep = i < stepIdx;
            const curStep = i === stepIdx;
            const pausedHere = isHold && curStep;
            return (
              <li key={k} className={`flex items-center gap-3 ${i > stepIdx ? 'text-mute' : ''} ${curStep ? (pausedHere ? 'font-bold text-amber-700' : 'font-bold text-brand') : ''}`}>
                <span className={`w-7 h-7 rounded-full grid place-items-center text-xs shrink-0 ${doneStep ? 'bg-brand text-white' : pausedHere ? 'bg-amber-100 text-amber-800 border border-amber-300' : curStep ? 'bg-brand text-white pulse' : 'border border-line text-mute'}`}>
                  {doneStep ? '✓' : pausedHere ? '⏸' : ''}
                </span>
                <span className="flex-1 text-sm">{label}</span>
                {pausedHere && <span className="pill bg-amber-100 text-amber-800">On hold</span>}
              </li>
            );
          })}
        </ol>
      )}

      {live && d.eta > 0 && <div className="card text-sm flex justify-between items-center"><span className="text-mute">Queue estimate</span><span><b>{d.ahead}</b> ahead · ~<b>{d.eta} min</b></span></div>}
      {live && perm === 'default' && <button className="btn2 w-full text-sm" onClick={async () => setPerm(await Notification.requestPermission())}>Notify me when ready</button>}

      {o.customer_note && (
        <div className="card space-y-1">
          <p className="lbl !mb-0">Your print instructions</p>
          <p className="text-sm text-ink whitespace-pre-wrap break-words">{o.customer_note}</p>
        </div>
      )}

      <details className="card" open>
        <summary className="lbl cursor-pointer !mb-0">Documents ({d.docs.length})</summary>
        <div className="text-sm space-y-2 mt-3 pt-2 border-t border-line/60">
          {d.docs.map((x, i) => <p key={i} className="flex justify-between gap-2"><span className="truncate">{x.name}</span><span className="shrink-0 text-mute">{x.pages} pg · <b className="text-ink">Rs. {x.price}</b></span></p>)}
        </div>
      </details>

      {o.shop_slug && (
        <a href={`/s/${o.shop_slug}`} className="btn2 flex items-center justify-center w-full text-sm">Place another order</a>
      )}
      <p className="text-xs text-mute text-center">Updates automatically every 4 seconds while open.</p>
    </main>
  );
}
