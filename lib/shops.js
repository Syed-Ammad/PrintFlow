// Pure multi-shop onboarding validation and atomic shop creation helpers.

export const RESERVED_SLUGS = new Set([
  'admin', 'api', 'auth', 'dashboard', 'login', 'logout', 'register', 'signup',
  'reset-password', 'forgot-password', 'track', 'pay', 's', 'shop', 'shops',
  'orders', 'files', 'qr', 'static', 'assets', 'health', 'status', 'support',
]);

export function slugify(input) {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

export function validateSlug(raw) {
  const slug = slugify(raw);
  if (slug.length < 3 || slug.length > 50) {
    return { ok: false, slug, error: 'Shop link must be 3 to 50 lowercase letters, numbers, or hyphens' };
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/.test(slug)) {
    return { ok: false, slug, error: 'Shop link must start and end with a letter or number' };
  }
  if (RESERVED_SLUGS.has(slug)) {
    return { ok: false, slug, error: 'That shop link is reserved. Please choose another.' };
  }
  return { ok: true, slug };
}

export function validateEmail(raw) {
  const email = String(raw || '').trim().toLowerCase().slice(0, 100);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { ok: false, email, error: 'Please enter a valid email address' };
  }
  return { ok: true, email };
}

export function validateRegistration(body) {
  const b = body && typeof body === 'object' ? body : {};
  const shopName = String(b.shopName || '').trim().slice(0, 60);
  if (shopName.length < 2) return { ok: false, error: 'Shop name must be at least 2 characters' };

  const slugRes = validateSlug(b.slug || shopName);
  if (!slugRes.ok) return { ok: false, error: slugRes.error };

  const address = String(b.address || '').trim().slice(0, 120);
  const hours = String(b.hours || '').trim().slice(0, 60) || '9:00 AM - 9:00 PM';
  const ownerName = String(b.ownerName || '').trim().slice(0, 60) || 'Shop Owner';

  const emailRes = validateEmail(b.email);
  if (!emailRes.ok) return { ok: false, error: emailRes.error };

  const password = typeof b.password === 'string' ? b.password : '';
  if (password.length < 8 || password.length > 100) {
    return { ok: false, error: 'Password must be 8 to 100 characters' };
  }

  return {
    ok: true,
    data: {
      shopName,
      slug: slugRes.slug,
      address,
      hours,
      ownerName,
      email: emailRes.email,
      password,
    },
  };
}

// Creates shop + default prices + owner user + audit row atomically.
export function createShopWithOwner(d, { data, pwHash, seedPrices, ip = '' }) {
  return d.transaction(() => {
    const existingSlug = d.prepare('SELECT id FROM shops WHERE slug=?').get(data.slug);
    if (existingSlug) {
      const err = new Error('This shop link is already taken');
      err.code = 'SLUG_TAKEN';
      throw err;
    }
    const existingEmail = d.prepare('SELECT id FROM users WHERE email=?').get(data.email);
    if (existingEmail) {
      const err = new Error('An account with this email already exists');
      err.code = 'EMAIL_TAKEN';
      throw err;
    }

    const s = d.prepare(
      "INSERT INTO shops (slug,name,address,hours,created_at) VALUES (?,?,?,?,datetime('now'))"
    ).run(data.slug, data.shopName, data.address, data.hours);
    const shopId = Number(s.lastInsertRowid);

    seedPrices(d, shopId);

    const u = d.prepare(
      "INSERT INTO users (shop_id,email,name,role,pw_hash) VALUES (?,?,?,'owner',?)"
    ).run(shopId, data.email, data.ownerName, pwHash);
    const userId = Number(u.lastInsertRowid);

    d.prepare('INSERT INTO audit (shop_id,user_id,action,detail,ip) VALUES (?,?,?,?,?)')
      .run(shopId, userId, 'register', `Shop registered: ${data.slug}`, String(ip).slice(0, 64));

    return { shopId, userId, slug: data.slug, shopName: data.shopName };
  })();
}
