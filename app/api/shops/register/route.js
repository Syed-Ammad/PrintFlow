import db, { seedShopPrices } from '@/lib/db';
import { hashPassword } from '@/lib/password';
import { startSession, clientIp, sameOrigin } from '@/lib/auth';
import { limited } from '@/lib/limit';
import { safeEq } from '@/lib/util';
import { getRegisterSecret } from '@/lib/settings';
import { validateSlug, validateRegistration, createShopWithOwner } from '@/lib/shops';

export async function GET(req) {
  if (limited(`slugcheck:${clientIp(req)}`, 60, 5 * 60 * 1000)) {
    return Response.json({ error: 'Too many requests' }, { status: 429 });
  }
  const sp = new URL(req.url).searchParams;
  const inviteRequired = !!getRegisterSecret();
  if (sp.get('config') === '1') {
    return Response.json({ inviteRequired });
  }
  const raw = sp.get('slug') || '';
  const check = validateSlug(raw);
  if (!check.ok) {
    return Response.json({ slug: check.slug, valid: false, available: false, error: check.error, inviteRequired });
  }
  const exists = !!db.prepare('SELECT 1 FROM shops WHERE slug=?').get(check.slug);
  return Response.json({ slug: check.slug, valid: true, available: !exists, inviteRequired });
}

export async function POST(req) {
  if (!sameOrigin(req)) return Response.json({ error: 'Blocked: bad origin' }, { status: 403 });
  const ip = clientIp(req);
  if (limited(`register:ip:${ip}`, 5, 15 * 60 * 1000)) {
    return Response.json({ error: 'Too many registrations. Please try again later.' }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const requiredSecret = getRegisterSecret();
  if (requiredSecret && !safeEq(String(body.inviteCode || '').trim(), requiredSecret)) {
    return Response.json({ error: 'Invalid or missing activation code. Please contact VEXNOVA / PrintFlow.' }, { status: 403 });
  }

  const parsed = validateRegistration(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  try {
    const pwHash = hashPassword(parsed.data.password);
    const created = createShopWithOwner(db, {
      data: parsed.data,
      pwHash,
      seedPrices: seedShopPrices,
      ip,
    });
    startSession(created.userId);
    return Response.json(
      {
        ok: true,
        shop: { slug: created.slug, name: created.shopName },
        user: { name: parsed.data.ownerName, email: parsed.data.email, role: 'owner' },
      },
      { status: 201 }
    );
  } catch (e) {
    if (e && (e.code === 'SLUG_TAKEN' || e.code === 'EMAIL_TAKEN')) {
      return Response.json({ error: e.message }, { status: 409 });
    }
    if (e && String(e.message || '').includes('UNIQUE constraint failed')) {
      return Response.json({ error: 'That shop link or email is already in use' }, { status: 409 });
    }
    console.error(e);
    return Response.json({ error: 'Could not register shop' }, { status: 500 });
  }
}
