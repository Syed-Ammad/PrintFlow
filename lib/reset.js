import crypto from 'crypto';

export const RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes

export function hashResetToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

export function issueResetToken(d, { userId, ttlMs = RESET_TTL_MS, now = Date.now() }) {
  const token = crypto.randomBytes(32).toString('base64url');
  const id = hashResetToken(token);
  const expiresAt = now + ttlMs;

  d.transaction(() => {
    d.prepare('DELETE FROM password_resets WHERE user_id=? AND used_at IS NULL').run(userId);
    d.prepare('INSERT INTO password_resets (id,user_id,expires_at) VALUES (?,?,?)').run(id, userId, expiresAt);
  })();

  return { token, expiresAt };
}

export function consumeResetToken(d, { token, newPassword, hashPassword, ip = '', now = Date.now() }) {
  const rawToken = String(token || '').trim();
  if (rawToken.length < 16 || rawToken.length > 200) {
    return { ok: false, status: 400, error: 'Invalid or expired reset link' };
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 100) {
    return { ok: false, status: 400, error: 'New password must be 8 to 100 characters' };
  }

  const id = hashResetToken(rawToken);
  const row = d.prepare(
    `SELECT pr.id, pr.user_id, pr.expires_at, pr.used_at, u.shop_id, u.email
     FROM password_resets pr JOIN users u ON u.id = pr.user_id
     WHERE pr.id = ?`
  ).get(id);

  if (!row || row.used_at !== null || row.expires_at <= now) {
    return { ok: false, status: 400, error: 'This reset link is invalid or has expired. Please request a new one.' };
  }

  // Respect Phase 4 active flag if present
  const userRow = d.prepare('SELECT * FROM users WHERE id=?').get(row.user_id);
  if (!userRow || userRow.active === 0) {
    return { ok: false, status: 400, error: 'This reset link is invalid or has expired. Please request a new one.' };
  }

  const pwHash = hashPassword(newPassword);
  const cleanIp = String(ip || '').slice(0, 64);

  const consumed = d.transaction(() => {
    const upd = d.prepare('UPDATE password_resets SET used_at=? WHERE id=? AND used_at IS NULL').run(now, row.id);
    if (upd.changes !== 1) return false;
    d.prepare('UPDATE users SET pw_hash=? WHERE id=?').run(pwHash, row.user_id);
    d.prepare('DELETE FROM sessions WHERE user_id=?').run(row.user_id); // invalidate all devices
    d.prepare('INSERT INTO audit (shop_id,user_id,action,detail,ip) VALUES (?,?,?,?,?)')
      .run(row.shop_id, row.user_id, 'password_reset', 'Password reset completed', cleanIp);
    return true;
  })();

  if (!consumed) {
    return { ok: false, status: 400, error: 'This reset link has already been used.' };
  }
  return { ok: true, status: 200, userId: row.user_id, shopId: row.shop_id, email: row.email };
}
