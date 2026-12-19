import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printflow-pay-test-'));

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function loadLib(name) {
  const src = fs.readFileSync(path.join(root, 'lib', name), 'utf8');
  const out = path.join(tmpDir, name.replace(/\.js$/, '.mjs'));
  fs.writeFileSync(out, src);
  return import(pathToFileURL(out).href);
}

test('payment HMAC signatures verify authentic callbacks and reject tampered payloads', async () => {
  const { signWebhook, verifyWebhookSignature, canonicalizePayload } = await loadLib('payments.js');
  const secret = 'test-integrity-salt-2026';
  const payload = { amount: '250', provider_ref: 'PF-JC-1-abcdef', status: 'paid', order_no: 'PRINT-2026-00001' };

  assert.equal(
    canonicalizePayload({ b: '2', a: '1', signature: 'ignored', empty: '' }),
    'a=1&b=2'
  );

  const sig = signWebhook('jazzcash', payload, secret);
  assert.equal(verifyWebhookSignature('jazzcash', payload, sig, secret), true);
  assert.equal(verifyWebhookSignature('easypaisa', payload, sig, secret), false);
  assert.equal(verifyWebhookSignature('jazzcash', { ...payload, amount: '1' }, sig, secret), false);
  assert.equal(verifyWebhookSignature('jazzcash', payload, 'deadbeef', secret), false);
  assert.equal(verifyWebhookSignature('jazzcash', payload, sig, 'wrong-secret'), false);
});

test('server-verified webhook updates order paid state, enforces amount check, and handles idempotent replays', async () => {
  const { BASE_SCHEMA_SQL, runMigrations } = await loadLib('migrations.js');
  const { createPaymentIntent, signWebhook, processVerifiedWebhook } = await loadLib('payments.js');

  const d = new Database(path.join(tmpDir, 'payments.db'));
  d.exec(BASE_SCHEMA_SQL);
  runMigrations(d);

  d.prepare('INSERT INTO shops (slug,name,address,hours,online_payments,payment_provider) VALUES (?,?,?,?,1,?)')
    .run('pay-shop', 'Pay Shop', '', '9-9', 'sandbox');
  const shop = d.prepare('SELECT * FROM shops WHERE slug=?').get('pay-shop');

  const ins = d.prepare("INSERT INTO orders (order_no,track_token,shop_id,total,status,pay_status) VALUES (?,?,?,?,'submitted','pending')")
    .run('PRINT-2026-00010', 'secret-tok', shop.id, 320);
  const order = d.prepare('SELECT * FROM orders WHERE id=?').get(ins.lastInsertRowid);

  const env = { PAYMENT_SANDBOX: '1', PAYMENT_SANDBOX_SECRET: 'sandbox-secret-xyz' };
  const intent = createPaymentIntent(d, { order, shop, provider: 'sandbox', origin: 'http://localhost:3000', env });
  assert.equal(intent.ok, true);
  assert.ok(intent.checkoutUrl.startsWith('/pay/'));

  // 1. Invalid signature rejected with 401
  const badSig = processVerifiedWebhook(d, {
    provider: 'sandbox',
    payload: { provider_ref: intent.ref, amount: '320', status: 'paid' },
    signature: 'invalid',
    secret: env.PAYMENT_SANDBOX_SECRET,
  });
  assert.equal(badSig.ok, false);
  assert.equal(badSig.status, 401);

  // 2. Amount mismatch rejected with 400 (even with valid signature)
  const badAmtPayload = { provider_ref: intent.ref, amount: '10', status: 'paid' };
  const badAmt = processVerifiedWebhook(d, {
    provider: 'sandbox',
    payload: badAmtPayload,
    signature: signWebhook('sandbox', badAmtPayload, env.PAYMENT_SANDBOX_SECRET),
    secret: env.PAYMENT_SANDBOX_SECRET,
  });
  assert.equal(badAmt.ok, false);
  assert.equal(badAmt.status, 400);

  // 3. Valid signed callback settles order & records paid_at, payment_method, audit
  const okPayload = { provider_ref: intent.ref, amount: '320', status: 'paid' };
  const okSig = signWebhook('sandbox', okPayload, env.PAYMENT_SANDBOX_SECRET);
  const settled = processVerifiedWebhook(d, {
    provider: 'sandbox',
    payload: okPayload,
    signature: okSig,
    secret: env.PAYMENT_SANDBOX_SECRET,
    ip: '127.0.0.1',
  });
  assert.equal(settled.ok, true);
  assert.equal(settled.idempotent, false);
  assert.equal(settled.payStatus, 'paid');

  const updated = d.prepare('SELECT * FROM orders WHERE id=?').get(order.id);
  assert.equal(updated.pay_status, 'paid');
  assert.equal(updated.payment_method, 'sandbox');
  assert.equal(updated.payment_ref, intent.ref);
  assert.ok(updated.paid_at);

  // 4. Duplicate replay is idempotent (returns 200 without duplicating audit)
  const auditCountBefore = d.prepare('SELECT COUNT(*) c FROM audit WHERE shop_id=?').get(shop.id).c;
  const replay = processVerifiedWebhook(d, {
    provider: 'sandbox',
    payload: okPayload,
    signature: okSig,
    secret: env.PAYMENT_SANDBOX_SECRET,
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.idempotent, true);
  const auditCountAfter = d.prepare('SELECT COUNT(*) c FROM audit WHERE shop_id=?').get(shop.id).c;
  assert.equal(auditCountAfter, auditCountBefore);

  d.close();
});
