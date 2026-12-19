import crypto from 'crypto';
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
export function verifyPassword(pw, stored) {
  if (typeof stored !== 'string' || !stored.includes(':')) return false;
  const [s, h] = stored.split(':');
  if (!s || !h || s.length % 2 !== 0 || h.length % 2 !== 0) return false;
  try {
    const salt = Buffer.from(s, 'hex'), b = Buffer.from(h, 'hex');
    if (salt.length === 0 || b.length === 0) return false;
    const a = crypto.scryptSync(String(pw), salt, 64);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
