import db, { TZ } from '@/lib/db';
import { ownerOnly } from '@/lib/guard';
import { audit } from '@/lib/auth';
import { toCsv } from '@/lib/csv';

const ALLOWED_DAYS = new Set(['7', '30', '90', 'all']);

export const GET = ownerOnly(async (req, user) => {
  const sp = new URL(req.url).searchParams;
  const rawDays = sp.get('days') || '30';
  const days = ALLOWED_DAYS.has(rawDays) ? rawDays : '30';

  let sql = `
    SELECT o.order_no, o.created_at, o.status, o.pay_status,
           COALESCE(o.payment_method, 'cash') AS payment_method,
           COALESCE(o.paid_at, '') AS paid_at,
           o.total, o.urgent, COALESCE(o.phone, '') AS phone,
           COALESCE(o.customer_note, '') AS customer_note,
           COALESCE(o.note, '') AS cancel_reason,
           COUNT(d.id) AS files_count,
           COALESCE(SUM(d.print_pages), 0) AS print_pages
    FROM orders o
    LEFT JOIN documents d ON d.order_id = o.id
    WHERE o.shop_id = ?
  `;
  const params = [user.shop_id];
  if (days !== 'all') {
    sql += ` AND o.created_at >= datetime('now', ?)`;
    params.push(`-${Number(days)} days`);
  }
  sql += ' GROUP BY o.id ORDER BY o.id DESC LIMIT 5000';

  const rows = db.prepare(sql).all(...params);
  const headers = [
    'order_no', 'created_at_utc', 'status', 'pay_status', 'payment_method',
    'paid_at_utc', 'total_rs', 'urgent', 'phone', 'files_count', 'print_pages',
    'customer_note', 'cancel_reason',
  ];
  const csvRows = rows.map((r) => [
    r.order_no,
    r.created_at,
    r.status,
    r.pay_status,
    r.payment_method,
    r.paid_at,
    r.total,
    r.urgent ? 'yes' : 'no',
    r.phone,
    r.files_count,
    r.print_pages,
    r.customer_note,
    r.cancel_reason,
  ]);

  const csv = '\ufeff' + toCsv(headers, csvRows);
  const today = new Date(Date.now() + TZ * 3600e3).toISOString().slice(0, 10);
  audit(user, 'export_csv', `Exported ${rows.length} orders (${days === 'all' ? 'all' : `${days}d`})`, req);

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="printflow-orders-${today}.csv"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
