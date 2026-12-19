import db, { cleanup, tzMod } from '@/lib/db';
import storage from '@/lib/storage';
import { admin } from '@/lib/guard';
import { audit } from '@/lib/auth';
import { FLOW, ACTIVE } from '@/lib/status';
import { clampInt } from '@/lib/util';

const FILTER_SQL = {
  active: `status IN (${ACTIVE.map((s) => `'${s}'`).join(',')})`,
  submitted: `status = 'submitted'`,
  printing: `status IN ('approved','printing')`,
  ready: `status = 'ready'`,
  hold: `status = 'hold'`,
  done: `status IN ('collected','cancelled')`,
  all: '1=1',
};
const QUEUE_FILTERS = new Set(['active', 'submitted', 'printing', 'ready', 'hold']);
const escLike = (s) => s.replace(/[!%_]/g, '!$&');

export const GET = admin(async (req, user) => {
  const sp = new URL(req.url).searchParams;
  const filter = Object.hasOwn(FILTER_SQL, sp.get('filter')) ? sp.get('filter') : 'all';
  const q = (sp.get('q') || '').trim().slice(0, 60);
  const limit = clampInt(sp.get('limit'), 1, 200, 50);
  const offset = clampInt(sp.get('offset'), 0, 100000, 0);

  const agg = db.prepare(`
    SELECT
      COUNT(*) AS total_all,
      COALESCE(SUM(CASE WHEN status IN ('submitted','approved','hold','printing','ready') THEN 1 ELSE 0 END), 0) AS c_active,
      COALESCE(SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END), 0) AS c_submitted,
      COALESCE(SUM(CASE WHEN status IN ('approved','printing') THEN 1 ELSE 0 END), 0) AS c_printing,
      COALESCE(SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END), 0) AS c_ready,
      COALESCE(SUM(CASE WHEN status = 'hold' THEN 1 ELSE 0 END), 0) AS c_hold,
      COALESCE(SUM(CASE WHEN status IN ('collected','cancelled') THEN 1 ELSE 0 END), 0) AS c_done,
      COALESCE(SUM(CASE WHEN pay_status = 'paid' AND date(COALESCE(paid_at, created_at), ${tzMod}) = date('now', ${tzMod}) THEN total ELSE 0 END), 0) AS today_cash,
      COALESCE(MAX(id), 0) AS max_id
    FROM orders WHERE shop_id=?
  `).get(user.shop_id);

  const params = [user.shop_id];
  let where = `shop_id=? AND ${FILTER_SQL[filter]}`;
  if (q) {
    const like = `%${escLike(q.toLowerCase())}%`;
    where += ` AND (LOWER(order_no) LIKE ? ESCAPE '!' OR LOWER(COALESCE(phone,'')) LIKE ? ESCAPE '!')`;
    params.push(like, like);
  }
  const orderBy = QUEUE_FILTERS.has(filter) ? 'urgent DESC, id ASC' : 'id DESC';
  const rows = db.prepare(`SELECT id,order_no,phone,status,pay_status,payment_method,paid_at,total,urgent,note,customer_note,created_at FROM orders WHERE ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...params, limit + 1, offset);
  const hasMore = rows.length > limit;
  const orders = hasMore ? rows.slice(0, limit) : rows;

  if (orders.length > 0) {
    const present = storage.listKeys();
    const ids = orders.map((o) => o.id);
    const docs = db.prepare(`SELECT id,order_id,name,pages,print_pages,settings,price,stored,deleted FROM documents WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY id ASC`).all(...ids);
    const byOrder = new Map();
    for (const { order_id, stored, deleted, settings, ...d } of docs) {
      let parsed = {};
      try { parsed = JSON.parse(settings); } catch {}
      const list = byOrder.get(order_id) || [];
      list.push({ ...d, settings: parsed, available: !deleted && present.has(stored) });
      byOrder.set(order_id, list);
    }
    for (const o of orders) o.docs = byOrder.get(o.id) || [];
  }

  const shop = db.prepare('SELECT name,accepting,auto_print,agent_token_hash,agent_last_seen FROM shops WHERE id=?').get(user.shop_id);
  return Response.json({
    orders,
    hasMore,
    shop: { name: shop.name, accepting: shop.accepting },
    agent: {
      paired: !!shop.agent_token_hash,
      online: !!shop.agent_token_hash && Number.isFinite(+shop.agent_last_seen) && Date.now() - +shop.agent_last_seen <= 30_000,
      autoPrint: !!shop.auto_print,
    },
    user: { name: user.name, email: user.email, role: user.role },
    stats: {
      counts: { active: agg.c_active, submitted: agg.c_submitted, printing: agg.c_printing, ready: agg.c_ready, hold: agg.c_hold, done: agg.c_done, all: agg.total_all },
      todayCash: agg.today_cash,
      maxId: agg.max_id,
    },
  });
});

export const PATCH = admin(async (req, user) => {
  const b = await req.json().catch(() => ({}));
  const o = db.prepare('SELECT * FROM orders WHERE id=? AND shop_id=?').get(+b.id, user.shop_id); // scoped to this shop
  if (!o) return Response.json({ error: 'Order not found' }, { status: 404 });
  const err = (m) => Response.json({ error: m }, { status: 400 });

  const pay = b.pay ?? o.pay_status, status = b.status ?? o.status;
  if (!['pending', 'paid', 'refunded'].includes(pay)) return err('Bad payment status');
  if (b.pay === 'refunded' && o.pay_status !== 'paid') return err('Only paid orders can be refunded');
  if (b.pay === 'paid' && o.status === 'cancelled') return err('Order is cancelled');
  if (b.status && !FLOW[o.status].includes(b.status)) return err(`Cannot move an order from "${o.status}" to "${b.status}"`);
  if (status === 'collected' && pay !== 'paid') return err('Receive payment before handing over');
  const note = status === 'cancelled' && b.note ? String(b.note).trim().slice(0, 120) : o.note;
  const markPaidNow = pay === 'paid' && o.pay_status !== 'paid';
  const payMethod = markPaidNow ? (o.payment_method || 'cash') : (o.payment_method || 'cash');

  if (markPaidNow) {
    db.prepare("UPDATE orders SET status=?, pay_status=?, payment_method=?, paid_at=datetime('now'), note=?, urgent=?, updated_at=datetime('now') WHERE id=?")
      .run(status, pay, payMethod, note, b.urgent === undefined ? o.urgent : b.urgent ? 1 : 0, o.id);
  } else {
    db.prepare("UPDATE orders SET status=?, pay_status=?, note=?, urgent=?, updated_at=datetime('now') WHERE id=?")
      .run(status, pay, note, b.urgent === undefined ? o.urgent : b.urgent ? 1 : 0, o.id);
  }
  if (status !== o.status) audit(user, 'status', `${o.order_no}: ${o.status} -> ${status}${note && status === 'cancelled' ? ` (${note})` : ''}`, req);
  if (pay !== o.pay_status) audit(user, 'payment', `${o.order_no}: ${o.pay_status} -> ${pay} (${payMethod})`, req);
  if (b.urgent !== undefined && !!b.urgent !== !!o.urgent) audit(user, 'priority', `${o.order_no}: urgent=${!!b.urgent}`, req);
  if (status === 'collected' || status === 'cancelled') cleanup(); // delete customer files now
  return Response.json({ ok: true });
});
