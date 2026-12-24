'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

const HIGHLIGHTS = [
  ['No WhatsApp or USB', 'Eliminate messy WhatsApp chats, flash drives, and manual file transfers at the counter.'],
  ['1-Click Auto Printing', 'Route A4, A3, B&W, and Colour jobs straight to the right shop printer automatically.'],
  ['Auto-Pricing & Reports', 'Custom shop rates, instant page counts, daily cash/online revenue, and staff roles built in.'],
  ['Private & Auto-Cleaned', 'Customer documents are used only for printing and deleted automatically after collection.'],
];

function PakistanFlag({ className = 'w-5 h-3.5' }) {
  return (
    <svg
      viewBox="0 0 30 20"
      className={`${className} rounded-[3px] shadow-sm ring-1 ring-black/10 shrink-0`}
      role="img"
      aria-label="Flag of Pakistan"
    >
      <rect width="30" height="20" fill="#01411C" />
      <rect width="7.5" height="20" fill="#FFFFFF" />
      <circle cx="19.3" cy="10" r="5.2" fill="#FFFFFF" />
      <circle cx="20.7" cy="8.9" r="4.5" fill="#01411C" />
      <polygon
        fill="#FFFFFF"
        points="22.1,6.1 22.6,7.5 24.1,7.5 22.9,8.4 23.3,9.8 22.1,9.0 20.9,9.8 21.3,8.4 20.1,7.5 21.6,7.5"
      />
    </svg>
  );
}

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState(undefined);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/auth')
      .then((r) => r.json())
      .then((d) => setUser(d.user || null))
      .catch(() => setUser(null));
  }, []);

  async function onLogin(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const r = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(d.error || 'Wrong email or password');
        setBusy(false);
        return;
      }
      router.push('/dashboard?welcome=back');
    } catch {
      setErr('Could not reach server. Please try again.');
      setBusy(false);
    }
  }

  async function onSwitchAccount() {
    await fetch('/api/auth', { method: 'DELETE' }).catch(() => {});
    setUser(null);
  }

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-12 space-y-8">
      {/* Top Hero + Auth Grid */}
      <div className="grid lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left: Brand, Pakistan First Banner & Value Pitch */}
        <section className="lg:col-span-7 space-y-6">
          {/* Natural Pakistan Emerald Badge */}
          <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-emerald-50/90 dark:bg-emerald-950/60 border border-emerald-700/20 dark:border-emerald-400/25 shadow-sm backdrop-blur-md">
            <PakistanFlag className="w-5 h-3.5" />
            <span className="text-xs font-bold tracking-wide text-emerald-900 dark:text-emerald-200">
              Pakistan&apos;s First Self-Service Printing Platform
            </span>
          </div>

          <header className="space-y-3">
            <div className="flex items-center gap-3.5">
              <img src="/logo.svg" alt="PrintFlow logo" className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl shadow-md shrink-0" />
              <div>
                <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-ink leading-tight">
                  PrintFlow
                </h1>
                <p className="text-sm font-semibold text-brand">Scan. Upload. Pay. Print.</p>
              </div>
            </div>
          </header>

          {/* Natural Advertisement Banner */}
          <div className="rounded-2xl p-5 bg-gradient-to-br from-[#01411C] via-emerald-800 to-teal-900 text-white shadow-lg shadow-emerald-950/15 border border-white/15 space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <PakistanFlag className="w-6 h-4" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-200">
                  Built for Print Shops Across Pakistan
                </span>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/15 text-white">
                By VEXNOVA
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold leading-snug">
              Upgrade your copy shop with smart QR ordering &amp; 1-click printing.
            </h2>
            <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed">
              Serve students and walk-in customers 3× faster. Set your own per-page rates, print automatically to your shop printers, and track every rupee of daily revenue from any desktop or phone.
            </p>
            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="rounded-xl bg-white/10 backdrop-blur-sm px-2 py-2 border border-white/10">
                <p className="text-sm sm:text-base font-extrabold">0 Apps</p>
                <p className="text-[11px] text-emerald-100/80">Works in browser</p>
              </div>
              <div className="rounded-xl bg-white/10 backdrop-blur-sm px-2 py-2 border border-white/10">
                <p className="text-sm sm:text-base font-extrabold">1-Click</p>
                <p className="text-[11px] text-emerald-100/80">Auto print agent</p>
              </div>
              <div className="rounded-xl bg-white/10 backdrop-blur-sm px-2 py-2 border border-white/10">
                <p className="text-sm sm:text-base font-extrabold">100%</p>
                <p className="text-[11px] text-emerald-100/80">Live order control</p>
              </div>
            </div>
          </div>

          {/* Desktop-visible Feature Grid */}
          <div className="hidden lg:grid grid-cols-2 gap-3">
            {HIGHLIGHTS.map(([title, desc]) => (
              <div key={title} className="card !p-3.5 space-y-1">
                <p className="font-semibold text-sm text-ink">{title}</p>
                <p className="text-xs text-mute leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Right: Shopkeeper Sign In & Register New Shop */}
        <section className="lg:col-span-5 lg:sticky lg:top-8 space-y-4">
          <div className="card !p-6 space-y-5">
            {user ? (
              <div className="space-y-4 text-center py-2">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 grid place-items-center text-xl font-bold">
                  ✓
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-brand">Signed In</p>
                  <h2 className="text-xl font-bold text-ink">Welcome back, {user.name}</h2>
                  <p className="text-xs text-mute">{user.email}</p>
                </div>
                <Link href="/dashboard" className="btn w-full flex items-center justify-center">
                  Open Shop Dashboard →
                </Link>
                <button
                  type="button"
                  onClick={onSwitchAccount}
                  className="text-xs font-semibold text-mute hover:text-ink underline"
                >
                  Sign in with a different account
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-1">
                  <span className="pill bg-blue-50 dark:bg-blue-500/20 text-brand">Shopkeeper Portal</span>
                  <h2 className="text-xl font-bold text-ink pt-1">Sign in to your shop</h2>
                  <p className="text-xs text-mute">
                    Enter your shopkeeper email and password to manage orders, printers, and rates.
                  </p>
                </div>

                <form onSubmit={onLogin} className="space-y-3.5">
                  <div>
                    <label className="lbl block" htmlFor="home-email">Email</label>
                    <input
                      id="home-email"
                      className="inp"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="owner@yourshop.pk"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="lbl block" htmlFor="home-pw">Password</label>
                      <Link href="/reset-password" className="text-xs font-semibold text-brand hover:underline mb-1.5">
                        Forgot password?
                      </Link>
                    </div>
                    <div className="relative">
                      <input
                        id="home-pw"
                        className="inp pr-16"
                        type={showPw ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPw((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-semibold text-mute hover:text-ink px-2 py-1 rounded-lg"
                      >
                        {showPw ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </div>

                  {err && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-300 bg-red-50 dark:bg-red-500/15 border border-red-200/70 dark:border-red-500/30 rounded-xl p-3">
                      {err}
                    </p>
                  )}

                  <button type="submit" className="btn w-full" disabled={busy}>
                    {busy ? 'Signing in…' : 'Sign in'}
                  </button>
                </form>

                <div className="relative flex items-center py-0.5">
                  <div className="flex-1 border-t border-line" />
                  <span className="px-3 text-[11px] font-semibold uppercase tracking-wider text-mute">New print shop?</span>
                  <div className="flex-1 border-t border-line" />
                </div>

                <Link
                  href="/register"
                  className="btn2 w-full flex items-center justify-center gap-2 !border-emerald-600/35 dark:!border-emerald-400/35 !text-emerald-800 dark:!text-emerald-300 hover:!bg-emerald-50/70 dark:hover:!bg-emerald-500/10"
                >
                  <span>Register a New Shop</span>
                  <span aria-hidden="true">→</span>
                </Link>
              </>
            )}
          </div>

          <p className="text-center text-xs text-mute px-2">
            Are you a customer? Simply scan the <b>QR code poster</b> at your print shop counter to upload and print.
          </p>
        </section>
      </div>

      {/* Mobile-visible Feature Highlights */}
      <section className="grid sm:grid-cols-2 gap-3 lg:hidden">
        {HIGHLIGHTS.map(([title, desc]) => (
          <div key={title} className="card !p-3.5 space-y-1">
            <p className="font-semibold text-sm text-ink">{title}</p>
            <p className="text-xs text-mute leading-relaxed">{desc}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
