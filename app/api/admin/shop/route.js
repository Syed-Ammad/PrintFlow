import db from '@/lib/db';
import { admin } from '@/lib/guard';
import { audit } from '@/lib/auth';
import { clampInt } from '@/lib/util';
import { PAYMENT_PROVIDERS, configuredProviders } from '@/lib/payments';

export const GET = admin(async (_req, user) => {
  const s = db.prepare('SELECT slug,name,address,hours,accepting,minutes_per_order,retention_hours,online_payments,payment_provider FROM shops WHERE id=?').get(user.shop_id);
  const log = user.role === 'owner'
    ? db.prepare('SELECT action,detail,created_at FROM audit WHERE shop_id=? ORDER BY id DESC LIMIT 30').all(user.shop_id)
    : [];
  return Response.json({
    shop: s,
    audit: log,
    user: { name: user.name, email: user.email, role: user.role },
    configuredProviders: configuredProviders(),
  });
});
export const PUT = admin(async (req, user) => {
  const b = await req.json().catch(() => ({}));
  const keys = Object.keys(b || {});
  const acceptingOnly = keys.length === 1 && keys[0] === 'accepting';
  if (user.role !== 'owner' && !acceptingOnly) {
    return Response.json({ error: 'Owner permission required' }, { status: 403 });
  }
  const s = db.prepare('SELECT * FROM shops WHERE id=?').get(user.shop_id);
  const t = (v, d, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : d);
  const onlinePayments = b.online_payments === undefined ? (s.online_payments || 0) : (b.online_payments ? 1 : 0);
  const paymentProvider = PAYMENT_PROVIDERS.includes(b.payment_provider) ? b.payment_provider : (s.payment_provider || 'sandbox');
  db.prepare('UPDATE shops SET name=?,address=?,hours=?,accepting=?,minutes_per_order=?,retention_hours=?,online_payments=?,payment_provider=? WHERE id=?').run(
    t(b.name, s.name, 60), t(b.address, s.address, 120), t(b.hours, s.hours, 60),
    b.accepting === undefined ? s.accepting : b.accepting ? 1 : 0,
    clampInt(b.minutes_per_order, 1, 60, s.minutes_per_order), clampInt(b.retention_hours, 1, 720, s.retention_hours),
    onlinePayments, paymentProvider, s.id);
  audit(user, 'shop', acceptingOnly ? `accepting=${!!b.accepting}` : 'Shop settings updated', req);
  return Response.json({ ok: true });
});
