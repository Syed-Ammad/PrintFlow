'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LABEL, parseDb } from '@/lib/status';

export default function OrderTicketPage({ params }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    fetch(`/api/admin/orders/${encodeURIComponent(params.id)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        setData(r.ok ? d : { error: d.error || 'Could not load order ticket' });
      })
      .catch(() => setData({ error: 'Could not reach server' }));
  }, [params.id]);

  if (!data) {
    return <main className="max-w-md mx-auto p-6 text-sm text-mute">Loading job ticket…</main>;
  }
  if (data.error) {
    return (
      <main className="max-w-md mx-auto p-6 space-y-3">
        <div className="card text-center space-y-2">
          <p className="font-semibold">Ticket unavailable</p>
          <p className="text-sm text-mute">{data.error}</p>
          <Link href="/dashboard" className="btn2 inline-flex items-center justify-center">Back to dashboard</Link>
        </div>
      </main>
    );
  }

  const { shop, order: o, docs } = data;
  const totalSheets = docs.reduce((s, d) => s + d.print_pages * (d.settings.copies || 1), 0);
  const payMethod = o.payment_method === 'easypaisa' ? 'Easypaisa' : o.payment_method === 'jazzcash' ? 'JazzCash' : o.payment_method === 'sandbox' ? 'Online' : 'Cash';
  const created = parseDb(o.created_at);

  return (
    <main className="max-w-md mx-auto p-4 space-y-4">
      <div className="flex items-center justify-between gap-2 no-print">
        <Link href="/dashboard" className="btn2 btn-sm inline-flex items-center">← Dashboard</Link>
        <button type="button" className="btn btn-sm" onClick={() => window.print()}>Print job ticket</button>
      </div>

      <section className="ticket card !p-5 space-y-4 border-2 border-ink/20">
        <header className="text-center border-b border-dashed border-slate-400 pb-3 space-y-0.5">
          <p className="font-bold text-base uppercase tracking-wide">{shop.name}</p>
          {shop.address && <p className="text-xs text-mute">{shop.address}</p>}
          <p className="text-[11px] text-mute">PRINT JOB TICKET</p>
        </header>

        <div className="text-center space-y-1">
          {!!o.urgent && (
            <p className="inline-block border-2 border-ink px-2.5 py-0.5 text-xs font-extrabold uppercase tracking-wider">★ URGENT PRIORITY ★</p>
          )}
          <h1 className="text-2xl font-extrabold tracking-wide font-mono">{o.order_no}</h1>
          <p className="text-xs text-mute">{created.toLocaleDateString()} · {created.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
        </div>

        <dl className="grid grid-cols-2 gap-y-1.5 text-xs border-y border-dashed border-slate-400 py-2.5">
          <dt className="text-mute">Status</dt>
          <dd className="text-right font-semibold">{LABEL[o.status] || o.status}</dd>
          <dt className="text-mute">Payment</dt>
          <dd className="text-right font-semibold uppercase">{o.pay_status === 'paid' ? `PAID (${payMethod})` : o.pay_status}</dd>
          {o.phone && <>
            <dt className="text-mute">Customer phone</dt>
            <dd className="text-right font-mono font-semibold">{o.phone}</dd>
          </>}
          <dt className="text-mute">Total sheets</dt>
          <dd className="text-right font-semibold">{totalSheets} ({docs.length} file{docs.length === 1 ? '' : 's'})</dd>
        </dl>

        {o.customer_note && (
          <div className="rounded-lg border border-ink/40 p-2.5 text-xs space-y-0.5">
            <p className="font-bold uppercase tracking-wider text-[10px]">Customer instructions</p>
            <p className="text-sm font-medium whitespace-pre-wrap break-words">{o.customer_note}</p>
          </div>
        )}

        <div className="space-y-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-mute">Files & Print Settings</p>
          <ol className="space-y-2.5 divide-y divide-dashed divide-slate-300">
            {docs.map((d, i) => {
              const s = d.settings || {};
              const extras = [
                ...['binding', 'stapling', 'lamination'].filter((k) => s[k]),
                ...(Array.isArray(s.customExtras) ? s.customExtras.map((k) => k.replace(/^custom_/, '').replace(/_[0-9a-f]{4}$/, '').replace(/_/g, ' ')) : []),
              ];
              return (
                <li key={d.id} className={i > 0 ? 'pt-2.5' : ''}>
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="font-bold break-words">{i + 1}. {d.name}</span>
                    <span className="font-bold shrink-0">Rs. {d.price}</span>
                  </div>
                  <p className="text-xs mt-0.5">
                    {s.size || 'A4'} · <b>{s.color ? 'COLOUR' : 'B&W'}</b> · {s.duplex ? 'Double-sided' : 'Single-sided'} · <b>{s.copies || 1}×</b>
                  </p>
                  <p className="text-xs text-mute">
                    {d.print_pages} pg{s.range === 'custom' ? ` (pages: ${s.rangeText})` : ' (all)'}
                    {s.orientation && s.orientation !== 'auto' ? ` · ${s.orientation}` : ''}
                    {extras.length ? ` · ${extras.join(', ')}` : ''}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>

        <footer className="border-t-2 border-ink pt-3 flex items-baseline justify-between">
          <span className="text-sm font-bold uppercase">Total</span>
          <span className="text-xl font-extrabold">Rs. {o.total}</span>
        </footer>
      </section>
    </main>
  );
}
