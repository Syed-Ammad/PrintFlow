'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';

export default function ResetPasswordPage() {
  const [token, setToken] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sentMsg, setSentMsg] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    const t = new URLSearchParams(location.search).get('token') || '';
    if (t) setToken(t);
  }, []);

  async function requestReset(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setSentMsg('');
    try {
      const r = await fetch('/api/auth/forgot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(d.error || 'Could not request reset link');
      } else {
        setSentMsg(d.message || 'If an account exists for that email, a reset link has been sent.');
      }
    } catch {
      setErr('Network problem. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function submitNewPassword(e) {
    e.preventDefault();
    if (password !== confirm) {
      setErr('Passwords do not match');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const r = await fetch('/api/auth/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(d.error || 'Could not reset password');
      } else {
        setDone(true);
      }
    } catch {
      setErr('Network problem. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen grid place-items-center p-4">
      <div className="card w-full max-w-sm space-y-4 !p-6">
        <div>
          <Link href="/dashboard" className="text-xs font-semibold text-brand">← Back to sign in</Link>
          <h1 className="text-2xl font-bold text-ink mt-1">{token ? 'Set new password' : 'Reset password'}</h1>
          <p className="text-mute text-sm mt-0.5">
            {token ? 'Choose a strong password (at least 8 characters).' : 'Enter your shop account email to receive a reset link.'}
          </p>
        </div>

        {done ? (
          <div className="space-y-3">
            <p className="rounded-xl bg-green-50 text-green-700 p-3 text-sm font-medium">
              Your password has been updated and all other sessions were signed out.
            </p>
            <Link href="/dashboard" className="btn flex items-center justify-center w-full">Sign in to dashboard</Link>
          </div>
        ) : token ? (
          <form onSubmit={submitNewPassword} className="space-y-3">
            <div className="relative">
              <input
                className="inp pr-16"
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="New password (8+ characters)"
                minLength={8}
                maxLength={100}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button type="button" className="absolute right-2 top-2 min-h-8 px-2 text-sm text-brand" onClick={() => setShowPw(!showPw)}>
                {showPw ? 'Hide' : 'Show'}
              </button>
            </div>
            <input
              className="inp"
              type={showPw ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Confirm new password"
              minLength={8}
              maxLength={100}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
            {err && <p role="alert" className="text-red-600 text-sm bg-red-50 rounded-xl p-3">{err}</p>}
            <button className="btn w-full" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
          </form>
        ) : (
          <form onSubmit={requestReset} className="space-y-3">
            <input
              className="inp"
              type="email"
              autoComplete="username"
              placeholder="you@yourshop.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            {err && <p role="alert" className="text-red-600 text-sm bg-red-50 rounded-xl p-3">{err}</p>}
            {sentMsg && (
              <div role="status" className="rounded-xl bg-blue-50 text-ink p-3 text-sm space-y-1">
                <p className="font-medium">{sentMsg}</p>
                <p className="text-xs text-mute">In local demo mode, check the terminal running PrintFlow for your reset link.</p>
              </div>
            )}
            <button className="btn w-full" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
          </form>
        )}
      </div>
    </main>
  );
}
