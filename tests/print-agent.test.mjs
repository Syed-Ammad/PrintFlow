import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printflow-agent-test-'));

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function loadLib(name) {
  const src = fs.readFileSync(path.join(root, 'lib', name), 'utf8');
  const out = path.join(tmpDir, name.replace(/\.js$/, '.mjs'));
  fs.writeFileSync(out, src);
  return import(pathToFileURL(out).href);
}

test('printer routing selects A3, Colour, B&W, default, or first available printer accurately', async () => {
  const { resolvePrinterForDoc, sanitizePrinterMap, sanitizePrinterList } = await loadLib('print-agent.js');

  const map = sanitizePrinterMap({
    default: 'Kyocera-Main',
    bw_a4: 'HP-LaserJet-BW',
    color_a4: 'Epson-Color',
    a3: 'Ricoh-A3',
    ignored: 'ShouldNotAppear',
  });
  assert.deepEqual(map, {
    default: 'Kyocera-Main',
    bw_a4: 'HP-LaserJet-BW',
    color_a4: 'Epson-Color',
    a3: 'Ricoh-A3',
  });

  assert.equal(resolvePrinterForDoc(map, { size: 'A3', color: false }), 'Ricoh-A3');
  assert.equal(resolvePrinterForDoc(map, { size: 'A4', color: true }), 'Epson-Color');
  assert.equal(resolvePrinterForDoc(map, { size: 'A4', color: false }), 'HP-LaserJet-BW');
  assert.equal(resolvePrinterForDoc({ default: 'Kyocera-Main' }, { size: 'A4', color: true }), 'Kyocera-Main');
  assert.equal(resolvePrinterForDoc({}, { size: 'A4', color: false }, ['Fallback-Printer']), 'Fallback-Printer');

  assert.deepEqual(sanitizePrinterList(['Kyocera', 'Kyocera', '  Epson  ', '']), ['Kyocera', 'Epson']);
});

test('print agent token pairing, job enqueue, atomic claim, completion -> ready, and shop isolation work end-to-end', async () => {
  const { BASE_SCHEMA_SQL, CURRENT_SCHEMA_VERSION, runMigrations } = await loadLib('migrations.js');
  const {
    generateAgentToken,
    hashAgentToken,
    findShopByAgentToken,
    enqueueOrderPrintJobs,
    claimNextPrintJob,
    completePrintJob,
    isAgentOnline,
  } = await loadLib('print-agent.js');

  const d = new Database(path.join(tmpDir, 'agent.db'));
  d.exec(BASE_SCHEMA_SQL);
  assert.equal(runMigrations(d), CURRENT_SCHEMA_VERSION);

  d.prepare('INSERT INTO shops (slug,name,address,hours) VALUES (?,?,?,?)').run('shop-a', 'Shop A', '', '9-9');
  d.prepare('INSERT INTO shops (slug,name,address,hours) VALUES (?,?,?,?)').run('shop-b', 'Shop B', '', '9-9');

  const tokenA = generateAgentToken();
  d.prepare('UPDATE shops SET agent_token_hash=?, auto_print=1, printer_map=? WHERE id=1')
    .run(hashAgentToken(tokenA), JSON.stringify({ bw_a4: 'Kyocera-A4', color_a4: 'Epson-Color' }));

  // Token resolves only Shop A and rejects bad tokens or suspended shops
  assert.equal(findShopByAgentToken(d, tokenA)?.id, 1);
  assert.equal(findShopByAgentToken(d, 'wrong-token-value-12345'), null);
  d.prepare('UPDATE shops SET active=0 WHERE id=1').run();
  assert.equal(findShopByAgentToken(d, tokenA), null);
  d.prepare('UPDATE shops SET active=1 WHERE id=1').run();

  // Seed order with 2 documents in Shop A
  const oId = Number(d.prepare("INSERT INTO orders (order_no,track_token,shop_id,total,status) VALUES ('PRINT-2026-00001','tok',1,100,'approved')").run().lastInsertRowid);
  d.prepare('INSERT INTO documents (order_id,name,stored,pages,print_pages,settings,price) VALUES (?,?,?,?,?,?,?)')
    .run(oId, 'notes.pdf', 'abc.pdf', 5, 5, JSON.stringify({ size: 'A4', color: false, duplex: false, copies: 2, range: 'custom', rangeText: '1-3' }), 60);
  d.prepare('INSERT INTO documents (order_id,name,stored,pages,print_pages,settings,price) VALUES (?,?,?,?,?,?,?)')
    .run(oId, 'cover.png', 'def.png', 1, 1, JSON.stringify({ size: 'A4', color: true, duplex: false, copies: 1, range: 'all' }), 40);

  // Enqueue print jobs
  const enq = enqueueOrderPrintJobs(d, { shopId: 1, orderId: oId });
  assert.equal(enq.ok, true);
  assert.equal(enq.count, 2);
  assert.equal(d.prepare('SELECT status FROM orders WHERE id=?').get(oId).status, 'printing');

  // Shop B cannot claim Shop A's jobs
  assert.equal(claimNextPrintJob(d, { shopId: 2, printers: ['Other-Printer'], now: 1_700_000_000_000 }), null);

  // Shop A agent polls and claims job 1 then job 2
  const now = 1_700_000_000_000;
  const j1 = claimNextPrintJob(d, { shopId: 1, printers: ['Kyocera-A4', 'Epson-Color'], now });
  assert.equal(j1.fileName, 'notes.pdf');
  assert.equal(j1.printerName, 'Kyocera-A4');
  assert.equal(j1.copies, 2);
  assert.equal(j1.pageRange, '1-3');
  assert.equal(isAgentOnline(d.prepare('SELECT agent_last_seen FROM shops WHERE id=1').get().agent_last_seen, now + 5000), true);
  assert.equal(isAgentOnline(d.prepare('SELECT agent_last_seen FROM shops WHERE id=1').get().agent_last_seen, now + 60000), false);

  const j2 = claimNextPrintJob(d, { shopId: 1, now: now + 1000 });
  assert.equal(j2.fileName, 'cover.png');
  assert.equal(j2.printerName, 'Epson-Color');

  // No more queued jobs
  assert.equal(claimNextPrintJob(d, { shopId: 1, now: now + 2000 }), null);

  // Completing job 1 keeps order in 'printing'; completing job 2 advances order to 'ready'
  const c1 = completePrintJob(d, { shopId: 1, jobId: j1.id, status: 'done' });
  assert.equal(c1.ok, true);
  assert.equal(c1.orderReady, false);
  assert.equal(d.prepare('SELECT status FROM orders WHERE id=?').get(oId).status, 'printing');

  const c2 = completePrintJob(d, { shopId: 1, jobId: j2.id, status: 'done' });
  assert.equal(c2.ok, true);
  assert.equal(c2.orderReady, true);
  assert.equal(d.prepare('SELECT status FROM orders WHERE id=?').get(oId).status, 'ready');

  d.close();
});
