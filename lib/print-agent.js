import crypto from 'crypto';

export const AGENT_ONLINE_MS = 30 * 1000;
export const PRINTER_SLOTS = ['default', 'bw_a4', 'color_a4', 'a3'];

export function hashAgentToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

export function generateAgentToken() {
  return `pf_ag_${crypto.randomBytes(24).toString('base64url')}`;
}

export function isAgentOnline(lastSeen, now = Date.now()) {
  const ts = Number(lastSeen);
  return Number.isFinite(ts) && ts > 0 && now - ts <= AGENT_ONLINE_MS;
}

export function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function sanitizePrinterList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const name = String(item || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 120);
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push(name);
      if (out.length >= 30) break;
    }
  }
  return out;
}

export function sanitizePrinterMap(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const clean = {};
  for (const key of PRINTER_SLOTS) {
    const v = typeof obj[key] === 'string' ? obj[key].replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 120) : '';
    if (v) clean[key] = v;
  }
  return clean;
}

export function resolvePrinterForDoc(printerMap, settings = {}, availablePrinters = []) {
  const map = printerMap && typeof printerMap === 'object' ? printerMap : {};
  if (settings.size === 'A3' && map.a3) return map.a3;
  if (settings.color === true && map.color_a4) return map.color_a4;
  if (settings.color === false && map.bw_a4) return map.bw_a4;
  if (map.default) return map.default;
  if (Array.isArray(availablePrinters) && availablePrinters.length > 0) return availablePrinters[0];
  return '';
}

export function extractBearerToken(req) {
  const h = req.headers.get('authorization') || '';
  if (!h.toLowerCase().startsWith('bearer ')) return '';
  return h.slice(7).trim().slice(0, 200);
}

export function findShopByAgentToken(d, rawToken) {
  const clean = String(rawToken || '').trim();
  if (clean.length < 16) return null;
  const hash = hashAgentToken(clean);
  return d.prepare(
    'SELECT id, slug, name, COALESCE(active,1) AS active, COALESCE(auto_print,0) AS auto_print, agent_last_seen, agent_printers, printer_map FROM shops WHERE agent_token_hash=? AND COALESCE(active,1)=1'
  ).get(hash) || null;
}

export function enqueueOrderPrintJobs(d, { shopId, orderId, printerOverride = '' }) {
  const order = d.prepare('SELECT id, order_no, status, shop_id FROM orders WHERE id=? AND shop_id=?').get(orderId, shopId);
  if (!order) return { ok: false, status: 404, error: 'Order not found' };
  if (order.status === 'cancelled' || order.status === 'collected') {
    return { ok: false, status: 400, error: `Cannot print an order that is ${order.status}` };
  }

  const shop = d.prepare('SELECT id, printer_map, agent_printers FROM shops WHERE id=?').get(shopId);
  const printerMap = safeJsonParse(shop?.printer_map, {});
  const availablePrinters = safeJsonParse(shop?.agent_printers, []);
  const docs = d.prepare(
    'SELECT id, name, stored, settings, deleted FROM documents WHERE order_id=? AND deleted=0 ORDER BY id ASC'
  ).all(order.id);
  if (!docs.length) {
    return { ok: false, status: 400, error: 'No printable files remain for this order' };
  }

  const cleanOverride = String(printerOverride || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 120);

  const jobIds = d.transaction(() => {
    const ids = [];
    const ins = d.prepare(`
      INSERT INTO print_jobs
        (shop_id, order_id, document_id, printer_name, copies, duplex, color, size, orientation, page_range, status)
      VALUES (?,?,?,?,?,?,?,?,?,?,'queued')
    `);
    for (const doc of docs) {
      const s = safeJsonParse(doc.settings, {});
      const printer = cleanOverride || resolvePrinterForDoc(printerMap, s, availablePrinters);
      const copies = Math.min(500, Math.max(1, Math.floor(+s.copies || 1)));
      const pageRange = s.range === 'custom' ? String(s.rangeText || '').slice(0, 100) : '';
      const r = ins.run(
        shopId,
        order.id,
        doc.id,
        printer,
        copies,
        s.duplex ? 1 : 0,
        s.color ? 1 : 0,
        ['A4', 'A3', 'A5'].includes(s.size) ? s.size : 'A4',
        ['auto', 'portrait', 'landscape'].includes(s.orientation) ? s.orientation : 'auto',
        pageRange
      );
      ids.push(Number(r.lastInsertRowid));
    }
    if (order.status === 'submitted' || order.status === 'approved') {
      d.prepare("UPDATE orders SET status='printing', updated_at=datetime('now') WHERE id=?").run(order.id);
    }
    return ids;
  })();

  return { ok: true, status: 200, orderNo: order.order_no, jobIds, count: jobIds.length };
}

export function claimNextPrintJob(d, { shopId, printers, now = Date.now() }) {
  return d.transaction(() => {
    if (Array.isArray(printers)) {
      const clean = sanitizePrinterList(printers);
      d.prepare('UPDATE shops SET agent_last_seen=?, agent_printers=? WHERE id=?')
        .run(now, JSON.stringify(clean), shopId);
    } else {
      d.prepare('UPDATE shops SET agent_last_seen=? WHERE id=?').run(now, shopId);
    }

    const job = d.prepare(`
      SELECT pj.id, pj.order_id, pj.document_id, pj.printer_name, pj.copies, pj.duplex, pj.color,
             pj.size, pj.orientation, pj.page_range, o.order_no, doc.name AS file_name, doc.stored
      FROM print_jobs pj
      JOIN orders o ON o.id = pj.order_id
      JOIN documents doc ON doc.id = pj.document_id
      WHERE pj.shop_id = ? AND pj.status = 'queued' AND doc.deleted = 0 AND o.status != 'cancelled'
      ORDER BY pj.id ASC
      LIMIT 1
    `).get(shopId);

    if (!job) return null;

    d.prepare("UPDATE print_jobs SET status='printing', updated_at=datetime('now') WHERE id=?").run(job.id);
    return {
      id: job.id,
      orderId: job.order_id,
      orderNo: job.order_no,
      documentId: job.document_id,
      fileName: job.file_name,
      ext: String(job.stored || '').split('.').pop() || 'pdf',
      printerName: job.printer_name || '',
      copies: job.copies,
      duplex: !!job.duplex,
      color: !!job.color,
      size: job.size,
      orientation: job.orientation,
      pageRange: job.page_range || '',
    };
  })();
}

export function completePrintJob(d, { shopId, jobId, status, error = '' }) {
  if (!['done', 'failed'].includes(status)) {
    return { ok: false, status: 400, error: 'Status must be done or failed' };
  }
  const job = d.prepare('SELECT id, order_id, status FROM print_jobs WHERE id=? AND shop_id=?').get(jobId, shopId);
  if (!job) return { ok: false, status: 404, error: 'Print job not found' };

  const cleanErr = status === 'failed' ? String(error || 'Print failed').trim().slice(0, 240) : null;
  let orderReady = false;

  d.transaction(() => {
    d.prepare("UPDATE print_jobs SET status=?, error=?, updated_at=datetime('now') WHERE id=?")
      .run(status, cleanErr, job.id);

    if (status === 'done') {
      const remaining = d.prepare(
        "SELECT COUNT(*) c FROM print_jobs WHERE order_id=? AND status IN ('queued','printing','failed')"
      ).get(job.order_id).c;
      if (remaining === 0) {
        const upd = d.prepare(
          "UPDATE orders SET status='ready', updated_at=datetime('now') WHERE id=? AND status='printing'"
        ).run(job.order_id);
        orderReady = upd.changes > 0;
      }
    }
  })();

  return { ok: true, status: 200, orderReady };
}
