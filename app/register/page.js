'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

export default function RegisterShopPage() {
  const router = useRouter();
  const [f, setF] = useState({
    shopName: '',
    slug: '',
    address: '',
    hours: '9:00 AM - 9:00 PM',
    ownerName: '',
    email: '',
    password: '',
    inviteCode: '',
  });
  const [inviteRequired, setInviteRequired] = useState(false);
  const [slugEdited, setSlugEdited] = useState(false);
  const [slugState, setSlugState] = useState(null);
  const [showPw, setShowPw] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [origin, setOrigin] = useState('');

  useEffect(() => {
    setOrigin(location.origin);
    fetch('/api/shops/register?config=1')
      .then((r) => r.json())
      .then((d) => { if (d && typeof d.inviteRequired === 'boolean') setInviteRequired(d.inviteRequired); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const clean = slugify(f.slug);
    if (clean.length < 3) {
      setSlugState(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/shops/register?slug=${encodeURIComponent(clean)}`);
        const d = await r.json().catch(() => ({}));
        if (!cancelled && r.ok) setSlugState(d);
      } catch {}
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [f.slug]);

  function onShopName(v) {
    setF((p) => ({ ...p, shopName: v, slug: slugEdited ? p.slug : slugify(v) }));
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await fetch('/api/shops/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(f),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(d.error || 'Could not create shop');
        setBusy(false);
        return;
      }
      router.push('/dashboard?welcome=1');
    } catch {
      setErr('Network problem. Please try again.');
      setBusy(false);
    }
  }

  const previewSlug = slugify(f.slug) || 'your-shop';

  return (
    <main className="max-w-md mx-auto min-h-screen p-5 py-8 space-y-5">
      <header className="space-y-3">
        <Link href="/" className="text-xs font-semibold text-brand">← Back to PrintFlow</Link>
        <div className="rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white p-4 flex items-center gap-3 shadow-md shadow-blue-600/20">
          <img src="/logo.svg" alt="PrintFlow" className="w-11 h-11 rounded-xl bg-white/15 p-0.5 shrink-0" />
          <div>
            <p className="text-[11px] uppercase tracking-wider font-semibold text-blue-100">Welcome to PrintFlow</p>
            <h1 className="text-xl font-bold leading-tight">Create your print shop</h1>
            <p className="text-xs text-blue-100 mt-0.5">Get your QR code, live queue, and custom rates in 1 minute.</p>
          </div>
        </div>
      </header>

      <form onSubmit={submit} className="card space-y-3.5 !p-5">
        <div>
          <label className="lbl block" htmlFor="shopName">Shop name</label>
          <input id="shopName" className="inp" placeholder="e.g. Fast Copy Center" maxLength={60} value={f.shopName} onChange={(e) => onShopName(e.target.value)} required />
        </div>

        <div>
          <label className="lbl block" htmlFor="slug">Shop QR link</label>
          <input
            id="slug"
            className="inp font-mono text-sm"
            placeholder="fast-copy-center"
            maxLength={50}
            value={f.slug}
            onChange={(e) => { setSlugEdited(true); setF({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }); }}
            required
          />
          <div className="flex items-center justify-between gap-2 mt-1.5 text-xs">
            <span className="text-mute truncate">{origin || 'https://printflow'}/s/<b className="text-ink">{previewSlug}</b></span>
            {slugState && (
              <span className={`shrink-0 font-semibold ${slugState.available ? 'text-green-700' : 'text-red-600'}`}>
                {slugState.available ? 'Available ✓' : slugState.error || 'Taken'}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="lbl block" htmlFor="address">Address (optional)</label>
            <input id="address" className="inp" placeholder="Main Market, Block B" maxLength={120} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
          </div>
          <div>
            <label className="lbl block" htmlFor="hours">Opening hours</label>
            <input id="hours" className="inp" placeholder="9:00 AM - 9:00 PM" maxLength={60} value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} />
          </div>
        </div>

        <hr className="border-line/70" />

        <div>
          <label className="lbl block" htmlFor="ownerName">Your name</label>
          <input id="ownerName" className="inp" placeholder="Shop Owner" maxLength={60} value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} required />
        </div>

        <div>
          <label className="lbl block" htmlFor="email">Owner email</label>
          <input id="email" className="inp" type="email" autoComplete="username" placeholder="you@yourshop.com" maxLength={100} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
        </div>

        <div>
          <label className="lbl block" htmlFor="password">Password</label>
          <div className="relative">
            <input
              id="password"
              className="inp pr-16"
              type={showPw ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              minLength={8}
              maxLength={100}
              value={f.password}
              onChange={(e) => setF({ ...f, password: e.target.value })}
              required
            />
            <button type="button" className="absolute right-2 top-2 min-h-8 px-2 text-sm text-brand" onClick={() => setShowPw(!showPw)}>
              {showPw ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {inviteRequired && (
          <div>
            <label className="lbl block" htmlFor="inviteCode">Activation code</label>
            <div className="relative">
              <input
                id="inviteCode"
                className="inp pr-16"
                type={showCode ? 'text' : 'password'}
                autoComplete="off"
                placeholder="Provided by VEXNOVA / PrintFlow"
                value={f.inviteCode}
                onChange={(e) => setF({ ...f, inviteCode: e.target.value })}
                required
              />
              <button type="button" className="absolute right-2 top-2 min-h-8 px-2 text-sm text-brand" onClick={() => setShowCode(!showCode)}>
                {showCode ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
        )}

        {err && <p role="alert" className="text-red-600 text-sm bg-red-50 rounded-xl p-3">{err}</p>}

        <button className="btn w-full" disabled={busy || (slugState && !slugState.available)}>
          {busy ? 'Creating shop…' : 'Create shop & open dashboard'}
        </button>

        <p className="text-xs text-mute text-center pt-1">
          Already have an account? <Link href="/dashboard" className="text-brand font-semibold">Sign in</Link>
        </p>
      </form>
    </main>
  );
}
