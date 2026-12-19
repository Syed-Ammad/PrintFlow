import db from '@/lib/db';
import { clientIp } from '@/lib/auth';
import { completePrintJob, extractBearerToken, findShopByAgentToken } from '@/lib/print-agent';

export async function POST(req, { params }) {
  const token = extractBearerToken(req);
  const shop = findShopByAgentToken(db, token);
  if (!shop) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const jobId = Math.floor(+params.id);
  if (!Number.isFinite(jobId) || jobId <= 0) {
    return Response.json({ error: 'Invalid job id' }, { status: 400 });
  }

  const b = await req.json().catch(() => ({}));
  const res = completePrintJob(db, {
    shopId: shop.id,
    jobId,
    status: b.status,
    error: b.error || '',
  });
  if (!res.ok) return Response.json({ error: res.error }, { status: res.status || 400 });

  db.prepare('INSERT INTO audit (shop_id,user_id,action,detail,ip) VALUES (?,NULL,?,?,?)')
    .run(shop.id, b.status === 'done' ? 'print_done' : 'print_failed', `Job #${jobId}: ${b.status}${b.error ? ` (${String(b.error).slice(0, 100)})` : ''}`, clientIp(req));

  return Response.json({ ok: true, orderReady: res.orderReady });
}
