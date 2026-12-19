# PrintFlow Production Deployment & Scaling Guide

PrintFlow runs out-of-the-box on a single machine using **SQLite (`better-sqlite3`)** and **local disk storage (`data/uploads`)**. This guide describes how to harden a single-server deployment and how to scale to multi-instance SaaS using **PostgreSQL**, **private object storage (S3 / Cloudflare R2 / MinIO)**, and **Redis**.

---

## 1. HTTPS, Reverse Proxy & Environment Security

Always deploy PrintFlow behind a TLS-terminating reverse proxy (Caddy or Nginx):

- Set environment variables:
  - `NODE_ENV=production`
  - `COOKIE_SECURE=1` (enforces `Secure` flag on `pf_session`)
  - `TRUST_PROXY=1` (only when the proxy strips client-supplied `X-Forwarded-For` and sets the real client IP)
  - `APP_BASE_URL=https://printflow.yourdomain.com`
  - `PAYMENT_SANDBOX=0` (disables local payment simulation in production)
  - `TZ_HOURS=5` (adjust to your shop/region timezone)
- Allow large multipart uploads (`MAX_BODY` in PrintFlow is 80 MB):
  - **Nginx**: `client_max_body_size 85m;`
  - **Caddy**: `request_body { max_size 85MB }`
- Pass `Host` and `X-Forwarded-Proto` headers so `sameOrigin` checks and `/api/qr` generate `https://` URLs accurately.

---

## 2. Database Migration Path (SQLite -> PostgreSQL)

For a single VPS handling dozens of print shops, SQLite in WAL mode is fast and reliable (with daily Litestream / `sqlite3 .backup` snapshots). Move to **PostgreSQL** when running multiple Next.js instances or high concurrent write volume.

### Schema Mapping (from `lib/migrations.js` v2)
- `INTEGER PRIMARY KEY AUTOINCREMENT` -> `BIGSERIAL PRIMARY KEY`
- `TEXT DEFAULT (datetime('now'))` -> `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- `REAL` for currency (`orders.total`, `prices.value`, `payment_intents.amount`) -> `NUMERIC(12,2)` or integer minor units
- `expires_at INTEGER` (epoch ms) -> `BIGINT` (or `TIMESTAMPTZ`)
- Keep all unique constraints and composite indexes:
  - `shops(slug)`, `users(email)`, `orders(order_no)`, `payment_intents(provider_ref)`
  - `idx_orders_shop`, `idx_orders_shop_created`, `idx_documents_order`, `idx_documents_deleted`, `idx_sessions_expires`, `idx_audit_shop`, `idx_users_shop`, `idx_payment_intents_order`, `idx_payment_intents_shop`, `idx_password_resets_user`, `idx_password_resets_expires`

### Code Changes When Moving to PostgreSQL
1. Replace `better-sqlite3` calls in `lib/db.js` with an async connection pool (`pg.Pool`) and parameterized `$1, $2` queries.
2. Replace `PRAGMA user_version` with a `schema_migrations(version INT PRIMARY KEY, applied_at TIMESTAMPTZ)` table run as a deploy-time migration step (never concurrently from multiple web workers).
3. Replace the in-memory `Map` in `lib/limit.js` with a shared Redis sliding-window/fixed-window counter so rate limits apply consistently across all app instances.

---

## 3. Private Object Storage (S3 / Cloudflare R2 / MinIO)

All file I/O is isolated behind **`lib/storage.js`** (`putObject`, `statObject`, `openReadStream`, `deleteObject`, `listKeys`).

### Recommended Production Setup
1. Provision a **strictly private** bucket (Block All Public Access = ON, default SSE-S3 or SSE-KMS encryption enabled).
2. Store keys under a shop-scoped prefix (e.g., `shops/{shop_id}/{uuid}.{ext}`) and keep `app/api/admin/files/[id]/route.js` as the sole authenticated download proxy (preserving shop ownership checks, RBAC, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`, and audit logging).
3. Implement an async S3/R2 adapter matching `lib/storage.js` using `@aws-sdk/client-s3` (`PutObjectCommand`, `HeadObjectCommand`, `GetObjectCommand`, `DeleteObjectCommand`).
4. Configure a bucket lifecycle expiration rule as a safety net (e.g., delete objects older than 30 days) in addition to PrintFlow's per-shop `retention_hours` cleanup job.
5. Run uploaded buffers through an antivirus scanner (e.g., ClamAV daemon `clamd`) before calling `storage.putObject(...)`.

---

## 4. Online Payments (Easypaisa & JazzCash)

PrintFlow's payment flow (`lib/payments.js`) never trusts browser-reported payment outcomes:
- Order totals are calculated exclusively on the server (`lib/pricing.js`).
- Webhooks (`/api/payments/webhook/easypaisa` and `/api/payments/webhook/jazzcash`) require a valid HMAC-SHA256 signature (`verifyWebhookSignature`), exact `provider_ref` lookup, exact amount match against `orders.total`, and idempotent settlement.

### Going Live Checklist
- Set `PAYMENT_SANDBOX=0`.
- Configure merchant credentials via secret manager / environment variables:
  - Easypaisa: `EASYPAISA_STORE_ID`, `EASYPAISA_SECRET`, `EASYPAISA_CHECKOUT_URL`
  - JazzCash: `JAZZCASH_MERCHANT_ID`, `JAZZCASH_INTEGRITY_SALT`, `JAZZCASH_CHECKOUT_URL`
- Register your HTTPS callback URLs in the merchant portal:
  - `https://printflow.yourdomain.com/api/payments/webhook/easypaisa`
  - `https://printflow.yourdomain.com/api/payments/webhook/jazzcash`
- If your merchant integration uses browser form POST directly to the gateway domain, add that gateway origin to `form-action` in `next.config.js`.
- Reconcile daily totals against the CSV export (`GET /api/admin/orders/export`) and `payment_intents` table.

---

## 5. Password Reset Email Delivery

Configure `lib/mailer.js` for production by setting:
- `APP_BASE_URL=https://printflow.yourdomain.com`
- `MAIL_WEBHOOK_URL` pointing to your internal email relay or serverless mailer (forwarding to Postmark, Resend, Amazon SES, or SMTP)
- `MAIL_WEBHOOK_TOKEN` for Bearer authentication on the mail webhook

Reset tokens are stored only as SHA-256 hashes in `password_resets`, expire after 30 minutes, are single-use, and revoke all active sessions on completion.

---

## 6. Operational Security & Backups

- **Backups**: Schedule automated encrypted backups of SQLite (using `.backup` or Litestream) or PostgreSQL (`pg_dump` / WAL archiving) with tested restore drills.
- **Dependencies**: Run `npm audit` on CI and apply security patches promptly.
- **Staff Hygiene**: Issue individual `staff` accounts via the owner dashboard rather than sharing the `owner` password; disable departing staff immediately to revoke all active sessions.
- **Privacy**: Keep `retention_hours` as low as operationally practical (default 48h) so customer documents are deleted promptly after collection or cancellation.
