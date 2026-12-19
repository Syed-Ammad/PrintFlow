import db from '@/lib/db';
import storage from '@/lib/storage';
import { extractBearerToken, findShopByAgentToken } from '@/lib/print-agent';

const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' };

export async function GET(req, { params }) {
  const token = extractBearerToken(req);
  const shop = findShopByAgentToken(db, token);
  if (!shop) return new Response('Unauthorized', { status: 401 });

  const jobId = Math.floor(+params.id);
  if (!Number.isFinite(jobId) || jobId <= 0) return new Response('Not found', { status: 404 });

  const row = db.prepare(`
    SELECT pj.id, pj.status, doc.name, doc.stored, doc.deleted
    FROM print_jobs pj
    JOIN documents doc ON doc.id = pj.document_id
    WHERE pj.id = ? AND pj.shop_id = ? AND pj.status IN ('queued','printing') AND doc.deleted = 0
  `).get(jobId, shop.id);

  const stat = row && storage.statObject(row.stored);
  if (!row || !stat) return new Response('File not found', { status: 404 });

  const ext = String(row.stored).split('.').pop();
  const stream = storage.openReadStream(row.stored);
  return new Response(stream, {
    headers: {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': String(stat.size),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
