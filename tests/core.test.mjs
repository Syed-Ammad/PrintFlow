import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printflow-test-'));

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function loadLib(name) {
  const src = fs.readFileSync(path.join(root, 'lib', name), 'utf8');
  const out = path.join(tmpDir, name.replace(/\.js$/, '.mjs'));
  fs.writeFileSync(out, src);
  return import(pathToFileURL(out).href);
}

test('password hashing verifies valid passwords and rejects malformed hashes', async () => {
  const { hashPassword, verifyPassword } = await loadLib('password.js');
  const hash = hashPassword('StrongPass!2026');
  assert.equal(verifyPassword('StrongPass!2026', hash), true);
  assert.equal(verifyPassword('wrong-password', hash), false);
  assert.equal(verifyPassword('any', ''), false);
  assert.equal(verifyPassword('any', null), false);
  assert.equal(verifyPassword('any', undefined), false);
  assert.equal(verifyPassword('any', 'no-colon'), false);
  assert.equal(verifyPassword('any', 'abc:def'), false);
  assert.equal(verifyPassword('any', 'zzzz:1234'), false);
});

test('pricing validates page ranges, sanitizes inputs, and computes totals', async () => {
  const { parseRange, sanitizeSettings, priceDoc } = await loadLib('pricing.js');

  assert.equal(parseRange('1-3, 2, 5-6', 10), 5);
  assert.equal(parseRange('0-2', 10), null);
  assert.equal(parseRange('5-2', 10), null);
  assert.equal(parseRange('1-11', 10), null);
  assert.equal(parseRange('abc', 10), null);
  assert.equal(parseRange('   ', 10), null);

  const sanitized = sanitizeSettings({
    size: 'A9',
    color: 'true',
    duplex: true,
    copies: 9999,
    range: 'weird',
    orientation: 'upside-down',
    binding: true,
    stapling: 'yes',
  });
  assert.deepEqual(sanitized, {
    size: 'A4',
    color: false,
    duplex: true,
    copies: 500,
    range: 'all',
    rangeText: '',
    orientation: 'auto',
    binding: true,
    stapling: false,
    lamination: false,
  });

  const prices = { a4_bw: 10, a3_color: 60, double_discount: 10, binding: 100 };
  assert.deepEqual(
    priceDoc(prices, 20, { size: 'A4', color: false, duplex: true, copies: 2, range: 'custom', rangeText: '1-5', binding: true }),
    { pages: 5, price: 290 }
  );
  assert.ok(priceDoc(prices, 20, { size: 'A5', color: false }).error);
  assert.ok(priceDoc(prices, 20, { size: 'A4', color: false, lamination: true }).error);
  assert.ok(priceDoc(prices, 10, { range: 'custom', rangeText: '1-99' }).error);

  // Custom extras created by shopkeeper
  const pricesWithCustom = { ...prices, custom_hard_cover_a1b2: 150 };
  assert.deepEqual(
    priceDoc(pricesWithCustom, 4, { size: 'A4', color: false, copies: 2, customExtras: ['custom_hard_cover_a1b2', 'invalid_key'] }),
    { pages: 4, price: 4 * 10 * 2 + 150 * 2 }
  );
  assert.ok(priceDoc(pricesWithCustom, 4, { size: 'A4', color: false, customExtras: ['custom_disabled_9999'] }).error);
});

test('file magic bytes and utility helpers behave safely', async () => {
  const { detectType, cleanName, safeEq, clampInt } = await loadLib('util.js');
  assert.equal(detectType(Buffer.from('%PDF-1.7\n...')), 'pdf');
  assert.equal(detectType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])), 'png');
  assert.equal(detectType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(detectType(Buffer.from('<script>alert(1)</script>')), null);

  assert.equal(cleanName('../../etc/passwd'), '.._.._etc_passwd');
  assert.equal(cleanName(''), 'file');
  assert.equal(safeEq('tok_123', 'tok_123'), true);
  assert.equal(safeEq('tok_123', 'tok_124'), false);
  assert.equal(safeEq('short', 'longer'), false);
  assert.equal(clampInt('999', 1, 60, 3), 60);
  assert.equal(clampInt('-5', 1, 60, 3), 1);
  assert.equal(clampInt('bad', 1, 60, 3), 3);
});

test('order status workflow transitions and timestamps work consistently', async () => {
  const { FLOW, ACTIVE, WAITING, parseDb } = await loadLib('status.js');
  assert.equal(FLOW.submitted.includes('approved'), true);
  assert.equal(FLOW.submitted.includes('collected'), false);
  assert.equal(FLOW.ready.includes('collected'), true);
  assert.deepEqual(FLOW.collected, []);
  assert.deepEqual(FLOW.cancelled, []);
  assert.equal(ACTIVE.includes('collected'), false);
  assert.equal(WAITING.includes('ready'), false);
  assert.equal(parseDb('2026-11-21 10:00:00').toISOString(), '2026-11-21T10:00:00.000Z');
});

test('in-memory rate limiter enforces max calls and resets on clearLimit', async () => {
  const { limited, clearLimit } = await loadLib('limit.js');
  const key = `test:${Date.now()}`;
  assert.equal(limited(key, 2, 60_000), false);
  assert.equal(limited(key, 2, 60_000), false);
  assert.equal(limited(key, 2, 60_000), true);
  clearLimit(key);
  assert.equal(limited(key, 2, 60_000), false);
});
