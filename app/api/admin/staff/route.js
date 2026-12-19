import db from '@/lib/db';
import { ownerOnly } from '@/lib/guard';
import { clientIp } from '@/lib/auth';
import { hashPassword } from '@/lib/password';
import { limited } from '@/lib/limit';
import { listShopUsers, createStaffUser, updateStaffUser } from '@/lib/rbac';

export const GET = ownerOnly(async (_req, user) => {
  return Response.json({ staff: listShopUsers(db, user.shop_id) });
});

export const POST = ownerOnly(async (req, user) => {
  const ip = clientIp(req);
  if (limited(`staff:add:${user.shop_id}`, 20, 15 * 60 * 1000)) {
    return Response.json({ error: 'Too many requests. Try again later.' }, { status: 429 });
  }
  const b = await req.json().catch(() => ({}));
  const password = typeof b.password === 'string' ? b.password : '';
  if (password.length < 8 || password.length > 100) {
    return Response.json({ error: 'Password must be 8 to 100 characters' }, { status: 400 });
  }

  const res = createStaffUser(db, {
    shopId: user.shop_id,
    name: b.name,
    email: b.email,
    pwHash: hashPassword(password),
    actorId: user.id,
    ip,
  });
  if (!res.ok) return Response.json({ error: res.error }, { status: res.status || 400 });
  return Response.json({ ok: true, user: res.user }, { status: 201 });
});

export const PATCH = ownerOnly(async (req, user) => {
  const ip = clientIp(req);
  const b = await req.json().catch(() => ({}));
  const targetId = Math.floor(+b.id);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    return Response.json({ error: 'Invalid staff account' }, { status: 400 });
  }

  let pwHash = null;
  if (b.password !== undefined) {
    if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 100) {
      return Response.json({ error: 'New password must be 8 to 100 characters' }, { status: 400 });
    }
    pwHash = hashPassword(b.password);
  }

  const res = updateStaffUser(db, {
    shopId: user.shop_id,
    actorId: user.id,
    targetId,
    active: b.active,
    pwHash,
    ip,
  });
  if (!res.ok) return Response.json({ error: res.error }, { status: res.status || 400 });
  return Response.json({ ok: true, user: res.user });
});
