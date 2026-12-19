import crypto from 'crypto';

export const PAYMENT_PROVIDERS = ['sandbox', 'easypaisa', 'jazzcash'];

export const PROVIDER_LABEL = {
  cash: 'Cash',
  sandbox: 'Online (Sandbox)',
  easypaisa: 'Easypaisa',
  jazzcash: 'JazzCash',
};

export function isSandboxAllowed(env = process.env) {
  if (env.PAYMENT_SANDBOX === '1') return true;
  if (env.PAYMENT_SANDBOX === '0') return false;
  return env.NODE_ENV !== 'production';
}

export function getProviderSecret(provider, env = process.env) {
  if (provider === 'easypaisa') return String(env.EASYPAISA_SECRET || '');
  if (provider === 'jazzcash') return String(env.JAZZCASH_INTEGRITY_SALT || '');
  if (provider === 'sandbox') {
    if (!isSandboxAllowed(env)) return '';
    return String(env.PAYMENT_SANDBOX_SECRET || 'printflow-local-sandbox-secret');
  }
  return '';
}

export function isProviderConfigured(provider, env = process.env) {
  if (provider === 'sandbox') return isSandboxAllowed(env) && !!getProviderSecret('sandbox', env);
  if (provider === 'easypaisa') return !!(env.EASYPAISA_STORE_ID && env.EASYPAISA_SECRET);
  if (provider === 'jazzcash') return !!(env.JAZZCASH_MERCHANT_ID && env.JAZZCASH_INTEGRITY_SALT);
  return false;
}

export function configuredProviders(env = process.env) {
  return {
    sandbox: isProviderConfigured('sandbox', env),
    easypaisa: isProviderConfigured('easypaisa', env),
    jazzcash: isProviderConfigured('jazzcash', env),
  };
}

// Deterministic key=value canonicalization for HMAC signing (mirrors Easypaisa / JazzCash integrity strings).
export function canonicalizePayload(payload) {
  const obj = payload && typeof payload === 'object' ? payload : {};
  const skip = new Set(['signature', 'secureHash', 'pp_SecureHash']);
  return Object.keys(obj)
    .filter((k) => !skip.has(k) && obj[k] !== undefined && obj[k] !== null && String(obj[k]) !== '')
    .sort()
    .map((k) => `${k}=${String(obj[k])}`)
    .join('&');
}

export function signWebhook(provider, payload, secret) {
  if (!secret) throw new Error('Missing payment signing secret');
  const data = `${provider}:${canonicalizePayload(payload)}`;
  return crypto.createHmac('sha256', String(secret)).update(data).digest('hex');
}

export function verifyWebhookSignature(provider, payload, signature, secret) {
  if (!secret || typeof signature !== 'string' || !signature.trim()) return false;
  const expected = signWebhook(provider, payload, secret);
  const a = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  const b = Buffer.from(expected.toLowerCase(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createPaymentIntent(d, { order, shop, provider, origin = '', env = process.env }) {
  if (!PAYMENT_PROVIDERS.includes(provider)) {
    return { ok: false, status: 400, error: 'Unsupported payment provider' };
  }
  if (!isProviderConfigured(provider, env)) {
    return {
      ok: false,
      status: 503,
      error: `${PROVIDER_LABEL[provider] || provider} is not configured on this server. Use Sandbox mode for local testing or pay cash at counter.`,
    };
  }
  if (order.status === 'cancelled') {
    return { ok: false, status: 400, error: 'Cannot pay for a cancelled order' };
  }
  if (order.pay_status === 'paid') {
    return { ok: false, status: 409, error: 'Order is already paid' };
  }

  const ref = `PF-${provider.slice(0, 2).toUpperCase()}-${order.id}-${crypto.randomBytes(6).toString('hex')}`;
  const amount = Math.round(Number(order.total) || 0);

  d.prepare(
    'INSERT INTO payment_intents (order_id,shop_id,provider,provider_ref,amount,status) VALUES (?,?,?,?,?,?)'
  ).run(order.id, shop.id, provider, ref, amount, 'initiated');

  if (provider === 'sandbox') {
    return {
      ok: true,
      ref,
      provider,
      amount,
      checkoutUrl: `/pay/${encodeURIComponent(ref)}?t=${encodeURIComponent(order.track_token)}`,
    };
  }

  // Live Easypaisa / JazzCash hosted checkout URL builder (server-signed integrity payload).
  const secret = getProviderSecret(provider, env);
  const callbackUrl = `${origin}/api/payments/webhook/${provider}`;
  const returnUrl = `${origin}/track/${encodeURIComponent(order.order_no)}?t=${encodeURIComponent(order.track_token)}`;
  const gatewayBase = provider === 'easypaisa'
    ? (env.EASYPAISA_CHECKOUT_URL || 'https://easypay.easypaisa.com.pk/easypay/Index.jsf')
    : (env.JAZZCASH_CHECKOUT_URL || 'https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/');

  const params = {
    merchant_id: provider === 'easypaisa' ? env.EASYPAISA_STORE_ID : env.JAZZCASH_MERCHANT_ID,
    provider_ref: ref,
    order_no: order.order_no,
    amount: String(amount),
    callback_url: callbackUrl,
    return_url: returnUrl,
  };
  const signature = signWebhook(provider, params, secret);
  const qs = new URLSearchParams({ ...params, signature }).toString();

  return {
    ok: true,
    ref,
    provider,
    amount,
    checkoutUrl: `${gatewayBase}?${qs}`,
  };
}

// Server-side verified payment callback processor (used by live webhooks and local sandbox).
export function processVerifiedWebhook(d, { provider, payload, signature, secret, ip = '' }) {
  if (!PAYMENT_PROVIDERS.includes(provider)) {
    return { ok: false, status: 400, error: 'Unknown payment provider' };
  }
  if (!secret) {
    return { ok: false, status: 503, error: 'Payment provider is not configured' };
  }
  if (!verifyWebhookSignature(provider, payload, signature, secret)) {
    return { ok: false, status: 401, error: 'Invalid payment signature' };
  }

  const ref = String(payload.provider_ref || payload.orderRefNumber || payload.pp_TxnRefNo || '').trim().slice(0, 100);
  if (!ref) return { ok: false, status: 400, error: 'Missing payment reference' };

  const rawStatus = String(payload.status || payload.transactionStatus || payload.pp_ResponseCode || '').trim().toLowerCase();
  const isPaid = ['paid', 'success', 'succeeded', 'completed', '000'].includes(rawStatus);
  const isFailed = ['failed', 'cancelled', 'declined', 'expired'].includes(rawStatus);
  if (!isPaid && !isFailed) {
    return { ok: false, status: 400, error: 'Unsupported payment outcome' };
  }

  const intent = d.prepare(
    `SELECT pi.*, o.order_no, o.status AS order_status, o.pay_status AS order_pay_status, o.total AS order_total
     FROM payment_intents pi JOIN orders o ON o.id = pi.order_id
     WHERE pi.provider_ref = ? AND pi.provider = ?`
  ).get(ref, provider);
  if (!intent) return { ok: false, status: 404, error: 'Payment reference not found' };

  const reportedAmount = Number(payload.amount ?? payload.pp_Amount);
  const expectedAmount = Math.round(Number(intent.order_total));
  if (!Number.isFinite(reportedAmount) || Math.abs(reportedAmount - expectedAmount) > 0.01) {
    return { ok: false, status: 400, error: 'Payment amount mismatch' };
  }

  // Idempotent: already settled as paid
  if (isPaid && (intent.status === 'paid' || intent.order_pay_status === 'paid')) {
    return { ok: true, status: 200, idempotent: true, orderNo: intent.order_no, payStatus: 'paid' };
  }

  if (intent.order_status === 'cancelled') {
    d.prepare("UPDATE payment_intents SET status='failed', raw_payload=?, updated_at=datetime('now') WHERE id=?")
      .run(JSON.stringify(payload).slice(0, 4000), intent.id);
    return { ok: false, status: 409, error: 'Order is already cancelled' };
  }

  const rawJson = JSON.stringify(payload).slice(0, 4000);
  const cleanIp = String(ip || '').slice(0, 64);

  d.transaction(() => {
    if (isPaid) {
      d.prepare("UPDATE payment_intents SET status='paid', raw_payload=?, updated_at=datetime('now') WHERE id=?")
        .run(rawJson, intent.id);
      d.prepare(
        "UPDATE orders SET pay_status='paid', payment_method=?, payment_ref=?, paid_at=datetime('now'), updated_at=datetime('now') WHERE id=? AND pay_status!='paid'"
      ).run(provider, ref, intent.order_id);
      d.prepare('INSERT INTO audit (shop_id,user_id,action,detail,ip) VALUES (?,NULL,?,?,?)')
        .run(intent.shop_id, 'payment_online', `${intent.order_no}: paid Rs. ${expectedAmount} via ${provider} (${ref})`, cleanIp);
    } else {
      d.prepare("UPDATE payment_intents SET status='failed', raw_payload=?, updated_at=datetime('now') WHERE id=?")
        .run(rawJson, intent.id);
      d.prepare('INSERT INTO audit (shop_id,user_id,action,detail,ip) VALUES (?,NULL,?,?,?)')
        .run(intent.shop_id, 'payment_failed', `${intent.order_no}: ${rawStatus} via ${provider} (${ref})`, cleanIp);
    }
  })();

  return { ok: true, status: 200, idempotent: false, orderNo: intent.order_no, payStatus: isPaid ? 'paid' : 'pending' };
}
