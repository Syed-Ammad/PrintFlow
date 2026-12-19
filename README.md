# PrintFlow - Phases 1 to 4 (Multi-Shop SaaS + Local Demo)

Next.js 14 App Router + SQLite (`better-sqlite3`) + Tailwind CSS. Runs fully on your laptop with zero external services required.

## Run
    npm install
    npm run dev          # or: npm run build && npm start
    npm test             # run unit & DB integration tests (uses isolated temp DBs)

On FIRST RUN the terminal prints the demo shopkeeper login (`owner@printflow.local` + a random password).
Open `/dashboard` once, then look at the terminal. To choose your own password up front:

    DASH_PASSWORD=YourStrongPass npm run dev
    (Windows PowerShell:  $env:DASH_PASSWORD="YourStrongPass"; npm run dev)

To reset everything: stop the server and delete the `data` folder.

- Home:              http://localhost:3000
- Demo customer UI:  http://localhost:3000/s/campus-print-point
- Register new shop: http://localhost:3000/register
- Shopkeeper portal: http://localhost:3000/dashboard
- Password reset:    http://localhost:3000/reset-password

## Demo on phones (same Wi-Fi or phone hotspot)
1. Find the laptop IP (`ipconfig` / `ip a`), e.g. `192.168.1.20`
2. Open `http://192.168.1.20:3000/dashboard` on the laptop -> Shop tab (QR code). The QR uses the address you opened.
3. Scan with a phone. Allow Node.js through the firewall.
4. Open the dashboard on a second phone too (bottom tabs, big buttons). "Add to Home Screen" makes it feel like an app.

## Implemented Features (Phases 1–4)
- **Phase 1 (Customer Flow)**: QR shop page (`/s/[slug]`), multi-file PDF/JPG/PNG upload with magic-byte checks and `pdf-lib` page counting, per-file print settings, live paper preview, instant pricing, order submission, and token-protected live tracking (`/track/[no]`).
- **Phase 2 (Shopkeeper Operations)**: scrypt auth + HttpOnly session cookies, order queue state machine (`submitted -> approved -> printing -> ready -> collected` / `hold` / `cancelled`), cash payment tracking, pricing editor, shop controls & QR poster, 7-day/30-day reports, and audit log.
- **Phase 3 (SaaS & Payments)**:
  - Multi-shop SaaS onboarding (`/register`, `POST /api/shops/register`) with unique slugs, isolated per-shop pricing, orders, and QR codes.
  - Online payments (Easypaisa / JazzCash architecture with server-verified HMAC-SHA256 webhooks + safe local sandbox simulator at `/pay/[ref]`), while keeping Cash at Counter always available.
  - Password reset / account recovery (`/reset-password`, single-use expiring tokens, terminal dev delivery + webhook email hook in `lib/mailer.js`).
  - Additive, non-destructive `PRAGMA user_version` SQLite migrations (`lib/migrations.js`), `payment_method` / `paid_at` tracking, and cash vs. online revenue reports.
- **Phase 4 (Staff Roles & Production Polish)**:
  - Staff accounts & Role-Based Access Control (`owner` vs `staff` enforced in `lib/guard.js` & `lib/rbac.js`, owner staff management UI with instant session revocation on disable).
  - Operational polish: optional customer print instructions (`customer_note`), printable monochrome order job ticket (`/dashboard/ticket/[id]`), and spreadsheet-safe CSV export (`/api/admin/orders/export`).
  - Storage adapter boundary (`lib/storage.js`) and full production scaling guide in [docs/PRODUCTION.md](docs/PRODUCTION.md).

## Security (built into the codebase)
- Passwords: scrypt hashes; random session token in HttpOnly + SameSite=Strict cookie (only its SHA-256 hash stored); 12 h expiry
- Login & recovery: rate limit per IP and per email, enumeration-safe responses, constant-time compare, single-use reset tokens revoking all sessions
- CSRF: SameSite=Strict + Origin check on every browser write request
- Payments: server calculates all prices; webhooks require HMAC-SHA256 signature verification, exact amount match, and idempotency
- Order privacy: tracking requires a secret random token, not just the sequential order number
- Uploads: real file signature checked (PDF/JPG/PNG), random stored names, path-traversal protection, nosniff, size/page/count limits, automatic retention deletion
- Tenant & RBAC isolation: every admin query is scoped to `user.shop_id`; owner-only routes enforce `ownerOnly` in `lib/guard.js`
- CSV export: RFC 4180 escaping with spreadsheet formula-injection neutralization
- Headers: CSP, X-Frame-Options, Referrer-Policy, Permissions-Policy; no `X-Powered-By`

## Production Deployment
See [docs/PRODUCTION.md](docs/PRODUCTION.md) for HTTPS/reverse-proxy configuration, PostgreSQL + Redis scaling, private S3/R2 object storage integration, live Easypaisa/JazzCash setup, and backups.

## Folder map
`lib/db.js`, `lib/migrations.js`, `lib/storage.js` (data & storage) · `lib/pricing.js`, `lib/status.js`, `lib/csv.js` (core domain) · `lib/auth.js`, `lib/guard.js`, `lib/rbac.js`, `lib/reset.js`, `lib/mailer.js`, `lib/limit.js` (security) · `lib/payments.js`, `lib/shops.js` (SaaS & payments) · `app/api/*` (backend) · `app/s/[slug]`, `app/track/[no]`, `app/pay/[ref]`, `app/register`, `app/reset-password`, `app/dashboard`, `app/dashboard/ticket/[id]` (UI) · `tests/*.test.mjs` (automated tests).
