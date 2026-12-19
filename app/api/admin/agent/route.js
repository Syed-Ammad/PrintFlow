import db from '@/lib/db';
import { admin, ownerOnly } from '@/lib/guard';
import { audit } from '@/lib/auth';
import {
  generateAgentToken,
  hashAgentToken,
  isAgentOnline,
  safeJsonParse,
  sanitizePrinterMap,
} from '@/lib/print-agent';

export const GET = admin(async (_req, user) => {
  const s = db.prepare(
    'SELECT auto_print, agent_token_hash, agent_last_seen, agent_printers, printer_map FROM shops WHERE id=?'
  ).get(user.shop_id);

  const jobs = db.prepare(`
    SELECT pj.id, pj.order_id, o.order_no, doc.name AS file_name, pj.printer_name,
           pj.copies, pj.status, pj.error, pj.created_at, pj.updated_at
    FROM print_jobs pj
    JOIN orders o ON o.id = pj.order_id
    JOIN documents doc ON doc.id = pj.document_id
    WHERE pj.shop_id = ?
    ORDER BY pj.id DESC
    LIMIT 15
  `).all(user.shop_id);

  return Response.json({
    paired: !!s?.agent_token_hash,
    online: isAgentOnline(s?.agent_last_seen),
    lastSeen: s?.agent_last_seen || null,
    autoPrint: !!s?.auto_print,
    printers: safeJsonParse(s?.agent_printers, []),
    printerMap: safeJsonParse(s?.printer_map, {}),
    jobs,
  });
});

export const POST = ownerOnly(async (req, user) => {
  const token = generateAgentToken();
  const hash = hashAgentToken(token);
  db.prepare('UPDATE shops SET agent_token_hash=?, agent_last_seen=NULL WHERE id=?').run(hash, user.shop_id);
  audit(user, 'agent_token', 'Generated new Print Agent pairing token', req);
  return Response.json({ ok: true, token });
});

export const PUT = ownerOnly(async (req, user) => {
  const b = await req.json().catch(() => ({}));
  const s = db.prepare('SELECT auto_print, printer_map FROM shops WHERE id=?').get(user.shop_id);
  const autoPrint = b.autoPrint === undefined ? (s?.auto_print || 0) : (b.autoPrint ? 1 : 0);
  const printerMap = b.printerMap === undefined
    ? safeJsonParse(s?.printer_map, {})
    : sanitizePrinterMap(b.printerMap);

  db.prepare('UPDATE shops SET auto_print=?, printer_map=? WHERE id=?')
    .run(autoPrint, JSON.stringify(printerMap), user.shop_id);
  audit(user, 'agent_config', `auto_print=${!!autoPrint}`, req);
  return Response.json({ ok: true, autoPrint: !!autoPrint, printerMap });
});

export const DELETE = ownerOnly(async (req, user) => {
  db.prepare("UPDATE shops SET agent_token_hash=NULL, agent_last_seen=NULL, auto_print=0, agent_printers='[]' WHERE id=?")
    .run(user.shop_id);
  audit(user, 'agent_revoke', 'Revoked Print Agent token', req);
  return Response.json({ ok: true });
});
