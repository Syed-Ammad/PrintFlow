import db from '@/lib/db';
import { admin, ownerOnly } from '@/lib/guard';
import { audit } from '@/lib/auth';
export const GET = admin(async (_req, user) => Response.json(db.prepare('SELECT key,label,value,enabled FROM prices WHERE shop_id=?').all(user.shop_id)));
export const PUT = ownerOnly(async (req, user) => {
  const rows = await req.json().catch(() => null);
  if (!Array.isArray(rows)) return Response.json({ error: 'Bad request' }, { status: 400 });
  const clean = [];
  for (const r of rows) {
    if (!r || typeof r.key !== 'string') return Response.json({ error: 'Invalid price item' }, { status: 400 });
    const max = r.key === 'double_discount' ? 100 : 100000;
    const raw = r.value;
    const val = typeof raw === 'number' ? raw : (typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN);
    if (!Number.isFinite(val) || val < 0 || val > max) {
      return Response.json({ error: `Invalid price for ${r.key} (must be 0 to ${max})` }, { status: 400 });
    }
    clean.push({ key: r.key, value: val, enabled: r.enabled ? 1 : 0 });
  }
  const up = db.prepare('UPDATE prices SET value=?, enabled=? WHERE shop_id=? AND key=?');
  db.transaction(() => clean.forEach((r) => up.run(r.value, r.enabled, user.shop_id, r.key)))();
  audit(user, 'prices', 'Price list updated', req);
  return Response.json({ ok: true });
});
