import crypto from 'crypto';
import db from '@/lib/db';
import { admin, ownerOnly } from '@/lib/guard';
import { audit } from '@/lib/auth';

export const GET = admin(async (_req, user) => Response.json(db.prepare('SELECT key,label,value,enabled FROM prices WHERE shop_id=? ORDER BY rowid ASC').all(user.shop_id)));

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
    const label = typeof r.label === 'string' && r.label.trim() ? r.label.trim().slice(0, 60) : null;
    clean.push({ key: r.key, label, value: val, enabled: r.enabled ? 1 : 0 });
  }
  const up = db.prepare('UPDATE prices SET label=COALESCE(?, label), value=?, enabled=? WHERE shop_id=? AND key=?');
  db.transaction(() => clean.forEach((r) => up.run(r.label, r.value, r.enabled, user.shop_id, r.key)))();
  audit(user, 'prices', 'Price list updated', req);
  return Response.json({ ok: true });
});

export const POST = ownerOnly(async (req, user) => {
  const b = await req.json().catch(() => ({}));
  const label = String(b.label || '').trim().slice(0, 60);
  if (label.length < 2) return Response.json({ error: 'Item name must be at least 2 characters' }, { status: 400 });
  const val = Number(b.value);
  if (!Number.isFinite(val) || val < 0 || val > 100000) {
    return Response.json({ error: 'Price must be between 0 and 100,000' }, { status: 400 });
  }
  const count = db.prepare("SELECT COUNT(*) c FROM prices WHERE shop_id=? AND key LIKE 'custom_%'").get(user.shop_id).c;
  if (count >= 20) return Response.json({ error: 'Maximum 20 custom items allowed' }, { status: 400 });

  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'item';
  const key = `custom_${slug}_${crypto.randomBytes(2).toString('hex')}`;
  db.prepare('INSERT INTO prices (shop_id, key, label, value, enabled) VALUES (?,?,?,?,1)').run(user.shop_id, key, label, val);
  audit(user, 'prices', `Added price item: ${label} (Rs. ${val})`, req);
  return Response.json({ ok: true, item: { key, label, value: val, enabled: 1 } }, { status: 201 });
});

export const DELETE = ownerOnly(async (req, user) => {
  const b = await req.json().catch(() => ({}));
  const key = String(b.key || '');
  if (!key.startsWith('custom_')) {
    return Response.json({ error: 'Core print rates cannot be deleted (turn their toggle OFF instead)' }, { status: 400 });
  }
  const res = db.prepare('DELETE FROM prices WHERE shop_id=? AND key=?').run(user.shop_id, key);
  if (res.changes === 0) return Response.json({ error: 'Item not found' }, { status: 404 });
  audit(user, 'prices', `Deleted custom item: ${key}`, req);
  return Response.json({ ok: true });
});
