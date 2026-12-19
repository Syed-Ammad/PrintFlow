'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function SandboxPayPage({ params }) {
  const router = useRouter();
  const [info, setInfo] = useState(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const t = new URLSearchParams(location.search).get('t') || '';
    setToken(t);
    fetch(`/api/payments/sandbox/complete?ref=${encodeURIComponent(params.ref)}&t=${encodeURIComponent(t)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        setInfo(r.ok ? d : { error: d.error || 'Payment session not found' });
      })
      .catch(() => setInfo({ error: 'Could not load payment session' }));
  }, [params.ref]);

  async function complete(outcome) {
    setBusy(true);
    setErr('');
    try {
      const r = await fetch('/api/payments/sandbox/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: params.ref, token, outcome }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(d.error || 'Could not process payment');
        setBusy(false);
        return;
      }
      router.push(`/track/${encodeURIComponent(d.orderNo)}?t=${encodeURIComponent(token)}`);
    } catch {
      setErr('Network error. Please try again.');
      setBusy(false);
    }
  }

  if (!info) {
    return (
      <main className="max-w-md mx-auto p-5 space-y-3">
        <div className="card h-48 animate-pulse bg-slate-100" />
      </main>
    );
  }
  if (info.error) {
    return (
      <main className="max-w-md mx-auto p-5">
        <div className="card text-center space-y-2">
          <p className="font-semibold">Payment unavailable</p>
          <p className="text-sm text-mute">{info.error}</p>
        </div>
      </main>
    );
  }

  const trackUrl = `/track/${encodeURIComponent(info.orderNo)}?t=${encodeURIComponent(token)}`;
  const alreadyPaid = info.payStatus === 'paid';

  return (
    <main className="max-w-md mx-auto min-h-screen p-5 pt-10 space-y-4">
      <div className="card space-y-4 !p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="pill bg-amber-100 text-amber-800">Local Payment Sandbox</span>
          <span className="text-xs text-mute font-mono">{info.orderNo}</span>
        </div>

        <div className="space-y-1">
          <p className="text-xs text-mute">{info.shopName}</p>
          <p className="text-3xl font-bold text-ink">Rs. {info.amount}</p>
          <p className="text-xs text-mute">
            Simulated Easypaisa / JazzCash checkout. No real money is charged; the server verifies a signed HMAC callback.
          </p>
        </div>

        {alreadyPaid ? (
          <div className="space-y-3">
            <p className="rounded-xl bg-green-50 text-green-700 p-3 text-sm font-medium">This order is already paid.</p>
            <a href={trackUrl} className="btn flex items-center justify-center w-full">Return to order tracking</a>
          </div>
        ) : (
          <div className="space-y-2.5 pt-1">
            {err && <p role="alert" className="text-red-600 text-sm bg-red-50 rounded-xl p-3">{err}</p>}
            <button type="button" className="btn w-full" disabled={busy} onClick={() => complete('paid')}>
              {busy ? 'Verifying payment…' : `Simulate Paid (Rs. ${info.amount})`}
            </button>
            <button type="button" className="btn2 w-full text-red-600" disabled={busy} onClick={() => complete('failed')}>
              Simulate Failed Payment
            </button>
            <a href={trackUrl} className="btn2 flex items-center justify-center w-full text-sm">
              Pay cash at counter instead
            </a>
          </div>
        )}
      </div>
    </main>
  );
}
