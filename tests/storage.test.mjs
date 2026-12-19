import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printflow-storage-test-'));

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function loadLib(name) {
  const src = fs.readFileSync(path.join(root, 'lib', name), 'utf8');
  const out = path.join(tmpDir, name.replace(/\.js$/, '.mjs'));
  fs.writeFileSync(out, src);
  return import(pathToFileURL(out).href);
}

test('local storage adapter writes, stats, streams, lists, sanitizes traversal keys, and deletes files safely', async () => {
  const { createLocalStorage } = await loadLib('storage.js');
  const uploadDir = path.join(tmpDir, 'uploads');
  const store = createLocalStorage(uploadDir);

  store.ensureReady();
  const payload = Buffer.from('%PDF-1.7\nhello-printflow');
  store.putObject('job-1.pdf', payload);

  assert.equal(store.statObject('job-1.pdf')?.size, payload.length);
  assert.equal(store.statObject('missing.pdf'), null);
  assert.equal(store.listKeys().has('job-1.pdf'), true);

  // Stream back exact contents
  const stream = store.openReadStream('job-1.pdf');
  const chunks = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  assert.deepEqual(Buffer.concat(chunks), payload);

  // Path traversal attempt is contained to baseDir
  store.putObject('../../outside.pdf', Buffer.from('safe'));
  assert.equal(fs.existsSync(path.join(uploadDir, 'outside.pdf')), true);
  assert.equal(fs.existsSync(path.join(tmpDir, 'outside.pdf')), false);

  // Idempotent delete
  store.deleteObject('job-1.pdf');
  store.deleteObject('job-1.pdf');
  assert.equal(store.statObject('job-1.pdf'), null);
});
