import db from '@/lib/db';
import { clientIp, sameOrigin } from '@/lib/auth';
import { limited } from '@/lib/limit';
import { hashPassword } from '@/lib/password';
import { consumeResetToken } from '@/lib/reset';

export async function POST(req) {
  if (!sameOrigin(req)) return Response.json({ error: 'Blocked: bad origin' }, { status: 403 });
  const ip = clientIp(req);
  if (limited(`reset:ip:${ip}`, 10, 15 * 60 * 1000)) {
    return Response.json({ error: 'Too many attempts. Please try again later.' }, { status: 429 });
  }

  const b = await req.json().catch(() => ({}));
  const res = consumeResetToken(db, {
    token: b.token,
    newPassword: b.password,
    hashPassword,
    ip,
  });

  if (!res.ok) {
    return Response.json({ error: res.error }, { status: res.status || 400 });
  }
  return Response.json({ ok: true });
}
