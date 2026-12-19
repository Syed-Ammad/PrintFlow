import db from '@/lib/db';
import { clientIp, sameOrigin } from '@/lib/auth';
import { limited } from '@/lib/limit';
import { issueResetToken } from '@/lib/reset';
import { sendPasswordResetEmail } from '@/lib/mailer';

const GENERIC_MSG = 'If an account exists for that email, a password reset link has been sent.';

export async function POST(req) {
  if (!sameOrigin(req)) return Response.json({ error: 'Blocked: bad origin' }, { status: 403 });
  const ip = clientIp(req);
  const b = await req.json().catch(() => ({}));
  const email = String(b.email || '').trim().toLowerCase().slice(0, 100);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return Response.json({ error: 'Please enter a valid email address' }, { status: 400 });
  }

  if (limited(`forgot:ip:${ip}`, 10, 15 * 60 * 1000) || limited(`forgot:mail:${email}`, 3, 15 * 60 * 1000)) {
    return Response.json({ error: 'Too many reset requests. Please try again in 15 minutes.' }, { status: 429 });
  }

  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (user && user.active !== 0) {
    try {
      const { token } = issueResetToken(db, { userId: user.id });
      const base = (process.env.APP_BASE_URL || req.headers.get('origin') || 'http://localhost:3000').replace(/\/+$/, '');
      const resetUrl = `${base}/reset-password?token=${encodeURIComponent(token)}`;
      await sendPasswordResetEmail({ to: user.email, name: user.name, resetUrl, expiresMinutes: 30 });
      db.prepare('INSERT INTO audit (shop_id,user_id,action,detail,ip) VALUES (?,?,?,?,?)')
        .run(user.shop_id, user.id, 'password_reset_request', 'Reset link issued', ip);
    } catch (e) {
      console.error('Password reset delivery failed:', e);
    }
  }

  // Always return the same response so attackers cannot enumerate registered emails.
  return Response.json({ ok: true, message: GENERIC_MSG });
}
