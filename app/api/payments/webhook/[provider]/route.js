import db from '@/lib/db';
import { limited } from '@/lib/limit';
import { clientIp } from '@/lib/auth';
import { getProviderSecret, processVerifiedWebhook } from '@/lib/payments';

// Server-to-server payment webhook (Easypaisa / JazzCash / Sandbox).
// Security relies strictly on HMAC-SHA256 signature verification, amount matching, and idempotency.
export async function POST(req, { params }) {
  const ip = clientIp(req);
  if (limited(`payhook:${ip}`, 120, 60 * 1000)) {
    return Response.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  const provider = String(params.provider || '').toLowerCase();
  const ct = (req.headers.get('content-type') || '').toLowerCase();
  let payload = {};
  try {
    if (ct.includes('application/x-www-form-urlencoded')) {
      const form = new URLSearchParams(await req.text());
      payload = Object.fromEntries(form.entries());
    } else {
      payload = await req.json();
    }
  } catch {
    return Response.json({ error: 'Invalid webhook payload' }, { status: 400 });
  }

  const signature =
    req.headers.get('x-printflow-signature') ||
    payload.signature ||
    payload.pp_SecureHash ||
    payload.secureHash ||
    '';

  const result = processVerifiedWebhook(db, {
    provider,
    payload,
    signature,
    secret: getProviderSecret(provider),
    ip,
  });

  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status || 400 });
  }
  return Response.json({ ok: true, orderNo: result.orderNo, payStatus: result.payStatus, idempotent: result.idempotent });
}
