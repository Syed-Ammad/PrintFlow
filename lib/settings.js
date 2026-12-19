import db from '@/lib/db';
import { hashPassword, verifyPassword } from '@/lib/password';
import { safeEq } from '@/lib/util';

export function getSetting(key, d = db) {
  try {
    const row = d.prepare('SELECT value FROM app_settings WHERE key=?').get(key);
    return row ? row.value : null;
  } catch {
    return null;
  }
}

export function setSetting(key, value, d = db) {
  if (value === null || value === undefined) {
    d.prepare('DELETE FROM app_settings WHERE key=?').run(key);
    return;
  }
  d.prepare(
    "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')"
  ).run(key, String(value));
}

export function getRegisterSecret(d = db, env = process.env) {
  const fromDb = getSetting('register_secret', d);
  if (fromDb !== null) return fromDb.trim();
  return String(env.REGISTER_SECRET || '').trim();
}

export function verifySuperAdminSecret(provided, d = db, env = process.env) {
  const raw = String(provided || '').trim();
  if (!raw) return { ok: false, configured: true };

  const dbHash = getSetting('superadmin_secret_hash', d);
  if (dbHash) {
    return { ok: verifyPassword(raw, dbHash), configured: true };
  }
  const envSecret = String(env.SUPERADMIN_SECRET || '').trim();
  if (!envSecret) {
    return { ok: false, configured: false };
  }
  return { ok: safeEq(raw, envSecret), configured: true };
}

export function setSuperAdminPassword(newPassword, d = db) {
  const pw = String(newPassword || '');
  if (pw.length < 8 || pw.length > 100) {
    return { ok: false, error: 'Super-Admin password must be 8 to 100 characters' };
  }
  setSetting('superadmin_secret_hash', hashPassword(pw), d);
  return { ok: true };
}
