import db from '@/lib/db';
import { limited } from '@/lib/limit';
import { clientIp } from '@/lib/auth';
import { claimNextPrintJob, extractBearerToken, findShopByAgentToken } from '@/lib/print-agent';

export async function POST(req) {
  const ip = clientIp(req);
  if (limited(`agpoll:${ip}`, 120, 60 * 1000)) {
    return Response.json({ error: 'Too many requests' }, { status: 429 });
  }

  const token = extractBearerToken(req);
  const shop = findShopByAgentToken(db, token);
  if (!shop) return Response.json({ error: 'Unauthorized agent token' }, { status: 401 });

  const b = await req.json().catch(() => ({}));
  const job = claimNextPrintJob(db, {
    shopId: shop.id,
    printers: Array.isArray(b.printers) ? b.printers : undefined,
  });

  return Response.json({ ok: true, shop: { name: shop.name, slug: shop.slug }, job });
}
