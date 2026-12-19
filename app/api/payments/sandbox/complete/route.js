import db from '@/lib/db';
import { safeEq } from '@/lib/util';
import { limited } from '@/lib/limit';
import { clientIp, sameOrigin } from '@/lib/auth';
import { getProviderSecret, isSandboxAllowed, processVerifiedWebhook, signWebhook } from '@/lib/payments';

export async function GET(req) {
  if (!isSandboxAllowed()) {
    return Response.json({ error: 'Sandbox payments are disabled' }, { status: 403 });
  }
  const sp = new URL(req.url).searchParams;
  const ref = String(sp.get('ref') || '').trim().slice(0, 100);
  const t = String(sp.get('t') || '').trim().slice(0, 60);

  const row = db.prepare(
    `SELECT pi.provider_ref, pi.provider, pi.amount, pi.status AS intent_status,
            o.order_no, o.track_token, o.pay_status, o.status AS order_status, s.name AS shop_name
     FROM payment_intents pi
     JOIN orders o ON o.id = pi.order_id
     JOIN shops s ON s.id = pi.shop_id
     WHERE pi.provider_ref = ? AND pi.provider = 'sandbox'`
  ).get(ref);

  if (!row || !row.track_token || !safeEq(t, row.track_token)) {
    return Response.json({ error: 'Payment session not found' }, { status: 404 });
  }
  return Response.json({
    ref: row.provider_ref,
    provider: row.provider,
    amount: row.amount,
    intentStatus: row.intent_status,
    orderNo: row.order_no,
    payStatus: row.pay_status,
    orderStatus: row.order_status,
    shopName: row.shop_name,
  });
}

export async function POST(req) {
  if (!isSandboxAllowed()) {
    return Response.json({ error: 'Sandbox payments are disabled' }, { status: 403 });
  }
  if (!sameOrigin(req)) return Response.json({ error: 'Blocked: bad origin' }, { status: 403 });
  const ip = clientIp(req);
  if (limited(`paysandbox:${ip}`, 30, 10 * 60 * 1000)) {
    return Response.json({ error: 'Too many requests' }, { status: 429 });
  }

  const b = await req.json().catch(() => ({}));
  const ref = String(b.ref || '').trim().slice(0, 100);
  const t = String(b.token || '').trim().slice(0, 60);
  const outcome = b.outcome === 'failed' ? 'failed' : 'paid';

  const row = db.prepare(
    `SELECT pi.provider_ref, pi.amount, o.order_no, o.track_token
     FROM payment_intents pi JOIN orders o ON o.id = pi.order_id
     WHERE pi.provider_ref = ? AND pi.provider = 'sandbox'`
  ).get(ref);

  if (!row || !row.track_token || !safeEq(t, row.track_token)) {
    return Response.json({ error: 'Payment session not found' }, { status: 404 });
  }

  const secret = getProviderSecret('sandbox');
  const payload = {
    provider_ref: row.provider_ref,
    order_no: row.order_no,
    amount: String(Math.round(Number(row.amount))),
    status: outcome,
    ts: String(Date.now()),
  };
  const signature = signWebhook('sandbox', payload, secret);
  const result = processVerifiedWebhook(db, {
    provider: 'sandbox',
    payload,
    signature,
    secret,
    ip,
  });

  if (!result.ok) return Response.json({ error: result.error }, { status: result.status || 400 });
  return Response.json({ ok: true, orderNo: result.orderNo, payStatus: result.payStatus });
}
