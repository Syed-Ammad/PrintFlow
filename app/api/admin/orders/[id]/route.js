import db from '@/lib/db';
import { admin } from '@/lib/guard';

export const GET = admin(async (_req, user, { params }) => {
  const id = Math.floor(+params.id);
  if (!Number.isFinite(id) || id <= 0) {
    return Response.json({ error: 'Order not found' }, { status: 404 });
  }
  const order = db.prepare(
    `SELECT id, order_no, phone, status, pay_status, payment_method, paid_at, total, urgent, note, customer_note, created_at
     FROM orders WHERE id=? AND shop_id=?`
  ).get(id, user.shop_id);
  if (!order) return Response.json({ error: 'Order not found' }, { status: 404 });

  const shop = db.prepare('SELECT name, address, hours, slug FROM shops WHERE id=?').get(user.shop_id);
  const rawDocs = db.prepare(
    'SELECT id, name, pages, print_pages, settings, price, deleted FROM documents WHERE order_id=? ORDER BY id ASC'
  ).all(order.id);
  const docs = rawDocs.map(({ settings, ...d }) => {
    let parsed = {};
    try { parsed = JSON.parse(settings); } catch {}
    return { ...d, settings: parsed };
  });

  return Response.json({ shop, order, docs });
});
