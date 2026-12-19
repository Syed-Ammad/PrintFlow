// Role-Based Access Control (owner vs staff) and shop-scoped staff account helpers.

export const ROLES = ['owner', 'staff'];

export function hasRole(user, allowedRoles = ROLES) {
  if (!user || user.active === 0) return false;
  return allowedRoles.includes(user.role);
}

export function listShopUsers(d, shopId) {
  return d.prepare(
    'SELECT id, name, email, role, COALESCE(active, 1) AS active, created_at FROM users WHERE shop_id=? ORDER BY CASE WHEN role=\'owner\' THEN 0 ELSE 1 END, id ASC'
  ).all(shopId);
}

export function createStaffUser(d, { shopId, name, email, pwHash, actorId = null, ip = '' }) {
  const cleanName = String(name || '').trim().slice(0, 60);
  if (cleanName.length < 2) return { ok: false, status: 400, error: 'Name must be at least 2 characters' };
  const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 100);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    return { ok: false, status: 400, error: 'Please enter a valid email address' };
  }

  const existing = d.prepare('SELECT id FROM users WHERE email=?').get(cleanEmail);
  if (existing) return { ok: false, status: 409, error: 'An account with this email already exists' };

  const res = d.transaction(() => {
    const ins = d.prepare(
      "INSERT INTO users (shop_id,email,name,role,pw_hash,active,created_at) VALUES (?,?,?,'staff',?,1,datetime('now'))"
    ).run(shopId, cleanEmail, cleanName, pwHash);
    const id = Number(ins.lastInsertRowid);
    d.prepare('INSERT INTO audit (shop_id,user_id,action,detail,ip) VALUES (?,?,?,?,?)')
      .run(shopId, actorId, 'staff_create', `Added staff: ${cleanEmail}`, String(ip || '').slice(0, 64));
    return id;
  })();

  return { ok: true, status: 201, user: { id: res, name: cleanName, email: cleanEmail, role: 'staff', active: 1 } };
}

export function updateStaffUser(d, { shopId, actorId, targetId, active, pwHash = null, ip = '' }) {
  const target = d.prepare('SELECT id, shop_id, email, name, role, COALESCE(active, 1) AS active FROM users WHERE id=? AND shop_id=?').get(targetId, shopId);
  if (!target) return { ok: false, status: 404, error: 'Staff account not found' };
  if (target.id === actorId || target.role === 'owner') {
    return { ok: false, status: 400, error: 'Owner account cannot be modified here' };
  }

  const nextActive = active === undefined ? target.active : (active ? 1 : 0);
  const cleanIp = String(ip || '').slice(0, 64);

  d.transaction(() => {
    if (pwHash) {
      d.prepare('UPDATE users SET active=?, pw_hash=? WHERE id=? AND shop_id=?').run(nextActive, pwHash, target.id, shopId);
      d.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
      d.prepare('INSERT INTO audit (shop_id,user_id,action,detail,ip) VALUES (?,?,?,?,?)')
        .run(shopId, actorId, 'staff_update', `Reset password for ${target.email}`, cleanIp);
    } else {
      d.prepare('UPDATE users SET active=? WHERE id=? AND shop_id=?').run(nextActive, target.id, shopId);
      if (nextActive === 0) {
        d.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
      }
      d.prepare('INSERT INTO audit (shop_id,user_id,action,detail,ip) VALUES (?,?,?,?,?)')
        .run(shopId, actorId, 'staff_update', `${target.email}: active=${!!nextActive}`, cleanIp);
    }
  })();

  return { ok: true, status: 200, user: { ...target, active: nextActive } };
}
