import db from '@/lib/db';
import { safeEq } from '@/lib/util';
import { limited } from '@/lib/limit';
import { clientIp, sameOrigin } from '@/lib/auth';
import { createPaymentIntent } from '@/lib/payments';

export async function POST(req) {
  if (!sameOrigin(req)) return Response.json({ error: 'Blocked: bad origin' }, { status: 403 });
  if (limited(`payinit:${clientIp(req)}`, 30, 10 * 60 * 1000)) {
    return Response.json({ error: 'Too many payment attempts. Please wait.' }, { status: 429 });
  }

  const b = await req.json().catch(() => ({}));
  const orderNo = String(b.orderNo || '').trim().slice(0, 40);
  const token = String(b.token || '').trim().slice(0, 60);
  if (!orderNo || !token) return Response.json({ error: 'Missing order details' }, { status: 400 });

  const order = db.prepare('SELECT * FROM orders WHERE order_no=?').get(orderNo);
  if (!order || !order.track_token || !safeEq(token, order.track_token)) {
    return Response.json({ error: 'Order not found' }, { status: 404 });
  }

  const shop = db.prepare('SELECT * FROM shops WHERE id=?').get(order.shop_id);
  if (!shop || !shop.online_payments) {
    return Response.json({ error: 'Online payments are not enabled for this shop' }, { status: 400 });
  }

  const origin = req.headers.get('origin') || '';
  const res = createPaymentIntent(db, {
    order,
    shop,
    provider: shop.payment_provider || 'sandbox',
    origin,
  });

  if (!res.ok) return Response.json({ error: res.error }, { status: res.status || 400 });
  return Response.json({ ok: true, ref: res.ref, provider: res.provider, amount: res.amount, checkoutUrl: res.checkoutUrl });
}
