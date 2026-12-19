import db from '@/lib/db';
import storage from '@/lib/storage';
import { clientIp, sameOrigin } from '@/lib/auth';
import { limited } from '@/lib/limit';
import { getRegisterSecret, setSetting, setSuperAdminPassword, verifySuperAdminSecret } from '@/lib/settings';

function authorize(req) {
  const ip = clientIp(req);
  if (limited(`superadmin:${ip}`, 30, 5 * 60 * 1000)) {
    return { ok: false, status: 429, error: 'Too many requests' };
  }
  const provided = String(req.headers.get('x-superadmin-secret') || '').trim();
  const check = verifySuperAdminSecret(provided);
  if (!check.configured) {
    return { ok: false, status: 503, error: 'SUPERADMIN_SECRET is not configured on the server' };
  }
  if (!check.ok) {
    return { ok: false, status: 401, error: 'Invalid Super-Admin password' };
  }
  return { ok: true };
}

export async function GET(req) {
  const auth = authorize(req);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

  const shops = db.prepare(`
    SELECT s.id, s.slug, s.name, s.address, s.hours,
           COALESCE(s.active, 1) AS active,
           s.accepting, s.online_payments, s.payment_provider, s.created_at,
           (SELECT COUNT(*) FROM users u WHERE u.shop_id = s.id) AS users_count,
           (SELECT COUNT(*) FROM orders o WHERE o.shop_id = s.id) AS orders_count,
           (SELECT COALESCE(SUM(o.total), 0) FROM orders o WHERE o.shop_id = s.id AND o.pay_status = 'paid') AS paid_revenue
    FROM shops s
    ORDER BY s.id DESC
  `).all();

  return Response.json({
    shops,
    settings: {
      registerSecret: getRegisterSecret(),
    },
  });
}

export async function PUT(req) {
  if (!sameOrigin(req)) return Response.json({ error: 'Blocked: bad origin' }, { status: 403 });
  const auth = authorize(req);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

  const b = await req.json().catch(() => ({}));
  if (b.registerSecret !== undefined) {
    const clean = String(b.registerSecret || '').trim().slice(0, 100);
    setSetting('register_secret', clean);
    return Response.json({ ok: true, registerSecret: clean });
  }
  if (b.newPassword !== undefined) {
    const res = setSuperAdminPassword(b.newPassword);
    if (!res.ok) return Response.json({ error: res.error }, { status: 400 });
    return Response.json({ ok: true });
  }
  return Response.json({ error: 'Nothing to update' }, { status: 400 });
}

export async function PATCH(req) {
  if (!sameOrigin(req)) return Response.json({ error: 'Blocked: bad origin' }, { status: 403 });
  const auth = authorize(req);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

  const b = await req.json().catch(() => ({}));
  const id = Math.floor(+b.id);
  if (!Number.isFinite(id) || id <= 0) return Response.json({ error: 'Invalid shop id' }, { status: 400 });

  const shop = db.prepare('SELECT id, slug FROM shops WHERE id=?').get(id);
  if (!shop) return Response.json({ error: 'Shop not found' }, { status: 404 });

  const active = b.active ? 1 : 0;
  db.transaction(() => {
    db.prepare('UPDATE shops SET active=? WHERE id=?').run(active, id);
    if (!active) {
      db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE shop_id=?)').run(id);
    }
  })();

  return Response.json({ ok: true, id, active });
}

export async function DELETE(req) {
  if (!sameOrigin(req)) return Response.json({ error: 'Blocked: bad origin' }, { status: 403 });
  const auth = authorize(req);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

  const b = await req.json().catch(() => ({}));
  const id = Math.floor(+b.id);
  if (!Number.isFinite(id) || id <= 0) return Response.json({ error: 'Invalid shop id' }, { status: 400 });

  const files = db.prepare(
    'SELECT d.stored FROM documents d JOIN orders o ON o.id=d.order_id WHERE o.shop_id=? AND d.deleted=0'
  ).all(id);

  const deleted = db.transaction(() => {
    const exists = db.prepare('SELECT id FROM shops WHERE id=?').get(id);
    if (!exists) return false;
    db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE shop_id=?)').run(id);
    db.prepare('DELETE FROM password_resets WHERE user_id IN (SELECT id FROM users WHERE shop_id=?)').run(id);
    db.prepare('DELETE FROM documents WHERE order_id IN (SELECT id FROM orders WHERE shop_id=?)').run(id);
    db.prepare('DELETE FROM payment_intents WHERE shop_id=?').run(id);
    db.prepare('DELETE FROM orders WHERE shop_id=?').run(id);
    db.prepare('DELETE FROM prices WHERE shop_id=?').run(id);
    db.prepare('DELETE FROM users WHERE shop_id=?').run(id);
    db.prepare('DELETE FROM audit WHERE shop_id=?').run(id);
    db.prepare('DELETE FROM shops WHERE id=?').run(id);
    return true;
  })();

  if (!deleted) return Response.json({ error: 'Shop not found' }, { status: 404 });
  for (const f of files) storage.deleteObject(f.stored);
  return Response.json({ ok: true });
}
