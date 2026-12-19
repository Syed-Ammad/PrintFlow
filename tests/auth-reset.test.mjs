import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printflow-reset-test-'));

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function loadLib(name) {
  const src = fs.readFileSync(path.join(root, 'lib', name), 'utf8');
  const out = path.join(tmpDir, name.replace(/\.js$/, '.mjs'));
  fs.writeFileSync(out, src);
  return import(pathToFileURL(out).href);
}

test('password reset token enforces expiry, single-use, invalidates prior tokens, and revokes active sessions', async () => {
  const { BASE_SCHEMA_SQL, runMigrations } = await loadLib('migrations.js');
  const { hashPassword, verifyPassword } = await loadLib('password.js');
  const { issueResetToken, consumeResetToken } = await loadLib('reset.js');

  const d = new Database(path.join(tmpDir, 'reset.db'));
  d.exec(BASE_SCHEMA_SQL);
  runMigrations(d);

  d.prepare('INSERT INTO shops (slug,name,address,hours) VALUES (?,?,?,?)').run('reset-shop', 'Reset Shop', '', '9-9');
  const uIns = d.prepare('INSERT INTO users (shop_id,email,name,role,pw_hash) VALUES (1,?,?,?,?)')
    .run('owner@reset.test', 'Owner', 'owner', hashPassword('OldPassword123'));
  const userId = Number(uIns.lastInsertRowid);

  // Create active session to verify it gets invalidated upon reset
  d.prepare('INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)').run('sess-hash-1', userId, Date.now() + 3600_000);

  const t0 = 1_700_000_000_000;
  const first = issueResetToken(d, { userId, ttlMs: 60_000, now: t0 });
  const second = issueResetToken(d, { userId, ttlMs: 60_000, now: t0 + 1000 });

  // Prior unused token was invalidated when a newer one was issued
  const staleRes = consumeResetToken(d, { token: first.token, newPassword: 'NewPassword456', hashPassword, now: t0 + 2000 });
  assert.equal(staleRes.ok, false);

  // Expired token rejected
  const expRes = consumeResetToken(d, { token: second.token, newPassword: 'NewPassword456', hashPassword, now: t0 + 120_000 });
  assert.equal(expRes.ok, false);

  // Weak password rejected without consuming token
  const weakRes = consumeResetToken(d, { token: second.token, newPassword: 'short', hashPassword, now: t0 + 2000 });
  assert.equal(weakRes.ok, false);

  // Valid token updates password and clears all sessions
  const okRes = consumeResetToken(d, { token: second.token, newPassword: 'NewPassword456', hashPassword, ip: '127.0.0.1', now: t0 + 5000 });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.userId, userId);

  const updated = d.prepare('SELECT pw_hash FROM users WHERE id=?').get(userId);
  assert.equal(verifyPassword('NewPassword456', updated.pw_hash), true);
  assert.equal(verifyPassword('OldPassword123', updated.pw_hash), false);
  assert.equal(d.prepare('SELECT COUNT(*) c FROM sessions WHERE user_id=?').get(userId).c, 0);

  // Single-use: replaying the same token fails
  const replay = consumeResetToken(d, { token: second.token, newPassword: 'AnotherPassword789', hashPassword, now: t0 + 6000 });
  assert.equal(replay.ok, false);

  d.close();
});
