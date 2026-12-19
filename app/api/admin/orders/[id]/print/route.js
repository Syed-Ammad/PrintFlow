import db from '@/lib/db';
import { admin } from '@/lib/guard';
import { audit } from '@/lib/auth';
import { enqueueOrderPrintJobs, isAgentOnline } from '@/lib/print-agent';

export const POST = admin(async (req, user, { params }) => {
  const orderId = Math.floor(+params.id);
  if (!Number.isFinite(orderId) || orderId <= 0) {
    return Response.json({ error: 'Order not found' }, { status: 404 });
  }

  const s = db.prepare('SELECT auto_print, agent_token_hash, agent_last_seen FROM shops WHERE id=?').get(user.shop_id);
  if (!s?.agent_token_hash) {
    return Response.json({ error: 'Print Agent is not paired yet. Pair it in Shop settings.' }, { status: 400 });
  }
  if (!isAgentOnline(s.agent_last_seen)) {
    return Response.json({ error: 'Print Agent is offline on this shop PC. Check that it is running, or use Open -> Ctrl+P.' }, { status: 503 });
  }

  const b = await req.json().catch(() => ({}));
  const res = enqueueOrderPrintJobs(db, {
    shopId: user.shop_id,
    orderId,
    printerOverride: b.printer || '',
  });
  if (!res.ok) return Response.json({ error: res.error }, { status: res.status || 400 });

  audit(user, 'print_queue', `${res.orderNo}: queued ${res.count} file(s) for Print Agent`, req);
  return Response.json({ ok: true, orderNo: res.orderNo, jobIds: res.jobIds, count: res.count });
});
