import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printflow-rbac-test-'));

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function loadLib(name) {
  const src = fs.readFileSync(path.join(root, 'lib', name), 'utf8');
  const out = path.join(tmpDir, name.replace(/\.js$/, '.mjs'));
  fs.writeFileSync(out, src);
  return import(pathToFileURL(out).href);
}

test('RBAC hasRole enforces owner vs staff and blocks deactivated users', async () => {
  const { hasRole } = await loadLib('rbac.js');
  const owner = { id: 1, role: 'owner', active: 1 };
  const staff = { id: 2, role: 'staff', active: 1 };
  const inactive = { id: 3, role: 'owner', active: 0 };

  assert.equal(hasRole(owner, ['owner']), true);
  assert.equal(hasRole(owner, ['owner', 'staff']), true);
  assert.equal(hasRole(staff, ['owner', 'staff']), true);
  assert.equal(hasRole(staff, ['owner']), false);
  assert.equal(hasRole(inactive, ['owner', 'staff']), false);
  assert.equal(hasRole(null, ['owner', 'staff']), false);
});

test('staff management isolates shops, protects owner account, and revokes sessions on disable', async () => {
  const { BASE_SCHEMA_SQL, runMigrations } = await loadLib('migrations.js');
  const { hashPassword, verifyPassword } = await loadLib('password.js');
  const { listShopUsers, createStaffUser, updateStaffUser } = await loadLib('rbac.js');

  const d = new Database(path.join(tmpDir, 'rbac.db'));
  d.exec(BASE_SCHEMA_SQL);
  runMigrations(d);

  d.prepare('INSERT INTO shops (slug,name,address,hours) VALUES (?,?,?,?)').run('shop-one', 'Shop One', '', '9-9');
  d.prepare('INSERT INTO shops (slug,name,address,hours) VALUES (?,?,?,?)').run('shop-two', 'Shop Two', '', '9-9');
  const owner1 = Number(d.prepare("INSERT INTO users (shop_id,email,name,role,pw_hash) VALUES (1,'o1@test.com','Owner 1','owner',?)").run(hashPassword('OwnerPass1')).lastInsertRowid);
  const owner2 = Number(d.prepare("INSERT INTO users (shop_id,email,name,role,pw_hash) VALUES (2,'o2@test.com','Owner 2','owner',?)").run(hashPassword('OwnerPass2')).lastInsertRowid);

  // Create staff for shop 1
  const created = createStaffUser(d, {
    shopId: 1,
    name: 'Counter Ali',
    email: 'ali@shop1.test',
    pwHash: hashPassword('StaffPass1'),
    actorId: owner1,
  });
  assert.equal(created.ok, true);
  assert.equal(created.user.role, 'staff');

  // Duplicate email rejected even across shops
  const dup = createStaffUser(d, {
    shopId: 2,
    name: 'Dup Ali',
    email: 'ali@shop1.test',
    pwHash: hashPassword('StaffPass2'),
    actorId: owner2,
  });
  assert.equal(dup.ok, false);
  assert.equal(dup.status, 409);

  // Shop 2 owner cannot see or modify Shop 1 staff
  assert.equal(listShopUsers(d, 2).length, 1);
  const crossShop = updateStaffUser(d, { shopId: 2, actorId: owner2, targetId: created.user.id, active: false });
  assert.equal(crossShop.ok, false);
  assert.equal(crossShop.status, 404);

  // Owner cannot disable self
  const selfMod = updateStaffUser(d, { shopId: 1, actorId: owner1, targetId: owner1, active: false });
  assert.equal(selfMod.ok, false);
  assert.equal(selfMod.status, 400);

  // Disabling staff immediately deletes their active sessions
  d.prepare('INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)').run('staff-sess-1', created.user.id, Date.now() + 3600_000);
  const disabled = updateStaffUser(d, { shopId: 1, actorId: owner1, targetId: created.user.id, active: false });
  assert.equal(disabled.ok, true);
  assert.equal(disabled.user.active, 0);
  assert.equal(d.prepare('SELECT COUNT(*) c FROM sessions WHERE user_id=?').get(created.user.id).c, 0);

  // Resetting staff password updates hash and clears sessions
  d.prepare('INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)').run('staff-sess-2', created.user.id, Date.now() + 3600_000);
  const pwReset = updateStaffUser(d, { shopId: 1, actorId: owner1, targetId: created.user.id, active: true, pwHash: hashPassword('NewStaffPass9') });
  assert.equal(pwReset.ok, true);
  assert.equal(d.prepare('SELECT COUNT(*) c FROM sessions WHERE user_id=?').get(created.user.id).c, 0);
  const row = d.prepare('SELECT pw_hash, active FROM users WHERE id=?').get(created.user.id);
  assert.equal(row.active, 1);
  assert.equal(verifyPassword('NewStaffPass9', row.pw_hash), true);

  d.close();
});
