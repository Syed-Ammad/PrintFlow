import Database from 'better-sqlite3';
import path from 'path';
import crypto from 'crypto';
import { hashPassword } from './password';
import { BASE_SCHEMA_SQL, runMigrations, seedShopPrices } from './migrations';
import storage from './storage';

export const DATA_DIR = process.env.PRINTFLOW_DATA_DIR || path.join(process.cwd(), 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const TZ = Number.isFinite(+process.env.TZ_HOURS) && process.env.TZ_HOURS ? +process.env.TZ_HOURS : 5; // Pakistan = UTC+5
export const tzMod = `'${TZ >= 0 ? '+' : ''}${TZ} hours'`;

function cleanupWith(d) {
  try {
    d.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    try {
      d.prepare('DELETE FROM password_resets WHERE expires_at < ? OR used_at IS NOT NULL').run(Date.now());
    } catch {}
    // Privacy: delete customer files when the order is finished, or after the shop's retention period.
    const rows = d.prepare(`SELECT d.id, d.stored FROM documents d JOIN orders o ON o.id=d.order_id JOIN shops s ON s.id=o.shop_id
      WHERE d.deleted=0 AND (o.status IN ('collected','cancelled') OR o.created_at < datetime('now','-' || s.retention_hours || ' hours'))`).all();
    for (const r of rows) {
      storage.deleteObject(r.stored);
      d.prepare('UPDATE documents SET deleted=1 WHERE id=?').run(r.id);
    }
  } catch (e) { console.error('cleanup failed', e); }
}

function init() {
  storage.ensureReady();
  const d = new Database(path.join(DATA_DIR, 'printflow.db'));
  d.pragma('journal_mode = WAL');
  d.pragma('foreign_keys = ON');
  d.exec(BASE_SCHEMA_SQL);
  runMigrations(d);
  if (!d.prepare('SELECT 1 FROM shops').get()) {
    d.prepare("INSERT INTO shops (slug,name,address,hours,created_at) VALUES (?,?,?,?,datetime('now'))")
      .run('campus-print-point', 'Campus Print Point', 'Near Main Gate, Islamabad', '8:00 AM - 9:00 PM');
    seedShopPrices(d, 1);
    const fromEnv = !!process.env.DASH_PASSWORD;
    const pw = process.env.DASH_PASSWORD || crypto.randomBytes(7).toString('base64url');
    d.prepare('INSERT INTO users (shop_id,email,name,pw_hash) VALUES (1,?,?,?)').run('owner@printflow.local', 'Shop Owner', hashPassword(pw));
    if (!fromEnv) console.log(`\n==========================================\n  FIRST RUN: shopkeeper login\n  Email:    owner@printflow.local\n  Password: ${pw}\n  (shown once - change it in Settings)\n==========================================\n`);
  }
  cleanupWith(d);
  setInterval(() => cleanupWith(d), 10 * 60 * 1000).unref?.();
  return d;
}

const db = globalThis.__pfdb || (globalThis.__pfdb = init());
export default db;
export { seedShopPrices };
export const cleanup = () => cleanupWith(db);
export const pricesFor = (shopId) => db.prepare('SELECT key,label,value FROM prices WHERE shop_id=? AND enabled=1').all(shopId);
export const priceMap = (shopId) => Object.fromEntries(pricesFor(shopId).map((r) => [r.key, r.value]));
