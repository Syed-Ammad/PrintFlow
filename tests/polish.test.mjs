import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printflow-polish-test-'));

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function loadLib(name) {
  const src = fs.readFileSync(path.join(root, 'lib', name), 'utf8');
  const out = path.join(tmpDir, name.replace(/\.js$/, '.mjs'));
  fs.writeFileSync(out, src);
  return import(pathToFileURL(out).href);
}

test('CSV serializer escapes RFC 4180 delimiters and neutralizes spreadsheet formula injection', async () => {
  const { csvCell, toCsv } = await loadLib('csv.js');

  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');

  // Formula injection protection
  assert.equal(csvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(csvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(csvCell('-2+3'), "'-2+3");
  assert.equal(csvCell('@SUM(1,2)'), "\"'@SUM(1,2)\"");

  const out = toCsv(['order_no', 'note'], [['PRINT-2026-00001', 'Bind, please']]);
  assert.equal(out, 'order_no,note\r\nPRINT-2026-00001,"Bind, please"\r\n');
});

test('customer_note persists independently from cancellation note after v2 migration', async () => {
  const { BASE_SCHEMA_SQL, runMigrations } = await loadLib('migrations.js');
  const d = new Database(path.join(tmpDir, 'notes.db'));
  d.exec(BASE_SCHEMA_SQL);
  runMigrations(d);

  d.prepare('INSERT INTO shops (slug,name,address,hours) VALUES (?,?,?,?)').run('note-shop', 'Note Shop', '', '9-9');
  d.prepare(
    "INSERT INTO orders (order_no,track_token,shop_id,total,customer_note,note) VALUES ('PRINT-2026-00050','tok',1,100,'Spiral bind all together',NULL)"
  ).run();
  d.prepare("UPDATE orders SET status='cancelled', note='Corrupt PDF' WHERE order_no='PRINT-2026-00050'").run();

  const row = d.prepare("SELECT customer_note, note FROM orders WHERE order_no='PRINT-2026-00050'").get();
  assert.equal(row.customer_note, 'Spiral bind all together');
  assert.equal(row.note, 'Corrupt PDF');
  d.close();
});
