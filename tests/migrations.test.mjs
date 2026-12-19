import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printflow-mig-test-'));

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function loadLib(name) {
  const src = fs.readFileSync(path.join(root, 'lib', name), 'utf8');
  const out = path.join(tmpDir, name.replace(/\.js$/, '.mjs'));
  fs.writeFileSync(out, src);
  return import(pathToFileURL(out).href);
}

test('PRAGMA user_version migration upgrades legacy Phase 2 DB non-destructively and idempotently', async () => {
  const { BASE_SCHEMA_SQL, CURRENT_SCHEMA_VERSION, runMigrations, seedShopPrices } = await loadLib('migrations.js');
  const dbPath = path.join(tmpDir, 'legacy.db');
  const d = new Database(dbPath);
  d.exec(BASE_SCHEMA_SQL);
  assert.equal(d.pragma('user_version', { simple: true }), 0);

  // Seed legacy Phase 2 data before migration
  d.prepare('INSERT INTO shops (slug,name,address,hours) VALUES (?,?,?,?)').run('legacy-shop', 'Legacy Print', 'Old St', '9-5');
  seedShopPrices(d, 1);
  d.prepare('INSERT INTO users (shop_id,email,name,pw_hash) VALUES (1,?,?,?)').run('legacy@local.test', 'Legacy Owner', 'salt:hash');
  d.prepare('INSERT INTO orders (order_no,track_token,shop_id,phone,status,pay_status,total) VALUES (?,?,?,?,?,?,?)')
    .run('PRINT-2026-00001', 'tok123', 1, '03001234567', 'collected', 'paid', 150);

  const v1 = runMigrations(d);
  assert.equal(v1, CURRENT_SCHEMA_VERSION);
  assert.equal(d.pragma('user_version', { simple: true }), CURRENT_SCHEMA_VERSION);

  // Re-running migration is safe and idempotent
  assert.equal(runMigrations(d), CURRENT_SCHEMA_VERSION);

  // Existing rows preserved with safe defaults
  const order = d.prepare('SELECT * FROM orders WHERE order_no=?').get('PRINT-2026-00001');
  assert.equal(order.total, 150);
  assert.equal(order.pay_status, 'paid');
  assert.equal(order.payment_method, 'cash');
  assert.equal(order.paid_at, null);

  const shop = d.prepare('SELECT * FROM shops WHERE slug=?').get('legacy-shop');
  assert.equal(shop.name, 'Legacy Print');
  assert.equal(shop.online_payments, 0);
  assert.equal(shop.payment_provider, 'sandbox');

  // New tables exist and work
  const tables = d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  assert.ok(tables.includes('payment_intents'));
  assert.ok(tables.includes('password_resets'));

  d.close();
});

test('multi-shop registration validates slugs, prevents duplicates, and isolates per-shop prices and orders', async () => {
  const { BASE_SCHEMA_SQL, runMigrations, seedShopPrices, DEFAULT_PRICES } = await loadLib('migrations.js');
  const { slugify, validateSlug, validateRegistration, createShopWithOwner } = await loadLib('shops.js');
  const { hashPassword } = await loadLib('password.js');

  assert.equal(slugify('  Fast Copy & Print!  '), 'fast-copy-print');
  assert.equal(validateSlug('dashboard').ok, false);
  assert.equal(validateSlug('ab').ok, false);
  assert.equal(validateSlug('campus-copy').ok, true);

  assert.equal(validateRegistration({ shopName: 'A', slug: 'abc', email: 'a@b.com', password: 'password123' }).ok, false);
  assert.equal(validateRegistration({ shopName: 'Alpha Print', slug: 'alpha-print', email: 'bad-email', password: 'password123' }).ok, false);
  assert.equal(validateRegistration({ shopName: 'Alpha Print', slug: 'alpha-print', email: 'a@b.com', password: 'short' }).ok, false);

  const d = new Database(path.join(tmpDir, 'saas.db'));
  d.exec(BASE_SCHEMA_SQL);
  runMigrations(d);

  const regA = validateRegistration({
    shopName: 'Alpha Print',
    slug: 'alpha-print',
    address: 'Block A',
    hours: '8-8',
    ownerName: 'Alice',
    email: 'alice@alpha.test',
    password: 'StrongPassword1',
  });
  assert.equal(regA.ok, true);
  const shopA = createShopWithOwner(d, { data: regA.data, pwHash: hashPassword(regA.data.password), seedPrices: seedShopPrices, ip: '127.0.0.1' });

  const regB = validateRegistration({
    shopName: 'Beta Copy',
    slug: 'beta-copy',
    ownerName: 'Bob',
    email: 'bob@beta.test',
    password: 'StrongPassword2',
  });
  assert.equal(regB.ok, true);
  const shopB = createShopWithOwner(d, { data: regB.data, pwHash: hashPassword(regB.data.password), seedPrices: seedShopPrices, ip: '127.0.0.1' });

  // Duplicate slug rejected
  assert.throws(
    () => createShopWithOwner(d, {
      data: { ...regB.data, slug: 'alpha-print', email: 'new@test.com' },
      pwHash: 'x:y',
      seedPrices: seedShopPrices,
    }),
    (err) => err.code === 'SLUG_TAKEN'
  );

  // Duplicate email rejected
  assert.throws(
    () => createShopWithOwner(d, {
      data: { ...regB.data, slug: 'gamma-print', email: 'alice@alpha.test' },
      pwHash: 'x:y',
      seedPrices: seedShopPrices,
    }),
    (err) => err.code === 'EMAIL_TAKEN'
  );

  // Isolated per-shop prices
  assert.equal(d.prepare('SELECT COUNT(*) c FROM prices WHERE shop_id=?').get(shopA.shopId).c, DEFAULT_PRICES.length);
  assert.equal(d.prepare('SELECT COUNT(*) c FROM prices WHERE shop_id=?').get(shopB.shopId).c, DEFAULT_PRICES.length);
  d.prepare("UPDATE prices SET value=99 WHERE shop_id=? AND key='a4_bw'").run(shopA.shopId);
  assert.equal(d.prepare("SELECT value FROM prices WHERE shop_id=? AND key='a4_bw'").get(shopA.shopId).value, 99);
  assert.equal(d.prepare("SELECT value FROM prices WHERE shop_id=? AND key='a4_bw'").get(shopB.shopId).value, 10);

  // Isolated per-shop orders
  d.prepare('INSERT INTO orders (order_no,track_token,shop_id,total) VALUES (?,?,?,?)').run('PRINT-2026-00101', 'tokA', shopA.shopId, 200);
  assert.equal(d.prepare('SELECT COUNT(*) c FROM orders WHERE shop_id=?').get(shopA.shopId).c, 1);
  assert.equal(d.prepare('SELECT COUNT(*) c FROM orders WHERE shop_id=?').get(shopB.shopId).c, 0);

  d.close();
});
