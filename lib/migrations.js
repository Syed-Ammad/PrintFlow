// Additive, non-destructive SQLite schema and PRAGMA user_version migrations.
// Safe to run repeatedly on existing Phase 1/2 databases without touching user data.

export const CURRENT_SCHEMA_VERSION = 5;

export const DEFAULT_PRICES = [
  ['a4_bw', 'A4 Black & White (per page)', 10],
  ['a4_color', 'A4 Colour (per page)', 30],
  ['a3_bw', 'A3 Black & White (per page)', 25],
  ['a3_color', 'A3 Colour (per page)', 60],
  ['a5_bw', 'A5 Black & White (per page)', 6],
  ['a5_color', 'A5 Colour (per page)', 20],
  ['double_discount', 'Double-sided discount (%)', 10],
  ['binding', 'Spiral binding (per copy)', 100],
  ['stapling', 'Stapling (per copy)', 10],
  ['lamination', 'Lamination (per copy)', 50],
];

export const BASE_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS shops (id INTEGER PRIMARY KEY, slug TEXT UNIQUE, name TEXT, address TEXT, hours TEXT,
    accepting INTEGER DEFAULT 1, minutes_per_order INTEGER DEFAULT 3, retention_hours INTEGER DEFAULT 48);
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, shop_id INTEGER, email TEXT UNIQUE, name TEXT, role TEXT DEFAULT 'owner', pw_hash TEXT);
  CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id INTEGER, expires_at INTEGER);
  CREATE TABLE IF NOT EXISTS prices (shop_id INTEGER, key TEXT, label TEXT, value REAL, enabled INTEGER DEFAULT 1, PRIMARY KEY(shop_id,key));
  CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, order_no TEXT UNIQUE, track_token TEXT, shop_id INTEGER, phone TEXT,
    status TEXT DEFAULT 'submitted', pay_status TEXT DEFAULT 'pending', total REAL, urgent INTEGER DEFAULT 0, note TEXT,
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));
  CREATE TABLE IF NOT EXISTS documents (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, name TEXT, stored TEXT, pages INTEGER,
    print_pages INTEGER, settings TEXT, price REAL, deleted INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER, user_id INTEGER, action TEXT, detail TEXT, ip TEXT,
    created_at TEXT DEFAULT (datetime('now')));
  CREATE INDEX IF NOT EXISTS idx_orders_shop ON orders(shop_id, status);
  CREATE INDEX IF NOT EXISTS idx_orders_shop_created ON orders(shop_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_documents_order ON documents(order_id);
  CREATE INDEX IF NOT EXISTS idx_documents_deleted ON documents(deleted);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_audit_shop ON audit(shop_id, id);
`;

export function seedShopPrices(d, shopId) {
  const ins = d.prepare('INSERT OR IGNORE INTO prices (shop_id,key,label,value) VALUES (?,?,?,?)');
  for (const [key, label, value] of DEFAULT_PRICES) {
    ins.run(shopId, key, label, value);
  }
}

function hasColumn(d, table, column) {
  const rows = d.prepare(`PRAGMA table_info(${table})`).all();
  return rows.some((r) => r.name === column);
}

function addColumnIfMissing(d, table, column, definition) {
  if (!hasColumn(d, table, column)) {
    d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

const MIGRATIONS = [
  {
    version: 1,
    up(d) {
      // Phase 3: payment tracking, per-shop online payment settings, payment intents, password resets
      addColumnIfMissing(d, 'orders', 'payment_method', "TEXT DEFAULT 'cash'");
      addColumnIfMissing(d, 'orders', 'paid_at', 'TEXT');
      addColumnIfMissing(d, 'orders', 'payment_ref', 'TEXT');

      addColumnIfMissing(d, 'shops', 'online_payments', 'INTEGER DEFAULT 0');
      addColumnIfMissing(d, 'shops', 'payment_provider', "TEXT DEFAULT 'sandbox'");
      addColumnIfMissing(d, 'shops', 'created_at', 'TEXT');

      d.exec(`
        CREATE TABLE IF NOT EXISTS payment_intents (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id INTEGER NOT NULL,
          shop_id INTEGER NOT NULL,
          provider TEXT NOT NULL,
          provider_ref TEXT UNIQUE NOT NULL,
          amount REAL NOT NULL,
          status TEXT NOT NULL DEFAULT 'initiated',
          raw_payload TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS password_resets (
          id TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          used_at INTEGER,
          created_at TEXT DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_payment_intents_order ON payment_intents(order_id);
        CREATE INDEX IF NOT EXISTS idx_payment_intents_shop ON payment_intents(shop_id, status);
        CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);
        CREATE INDEX IF NOT EXISTS idx_password_resets_expires ON password_resets(expires_at);
        CREATE INDEX IF NOT EXISTS idx_users_shop ON users(shop_id);
      `);
    },
  },
  {
    version: 2,
    up(d) {
      // Phase 4: staff account active flag & optional customer print instructions
      addColumnIfMissing(d, 'users', 'active', 'INTEGER DEFAULT 1');
      addColumnIfMissing(d, 'users', 'created_at', 'TEXT');
      addColumnIfMissing(d, 'orders', 'customer_note', "TEXT DEFAULT ''");
    },
  },
  {
    version: 3,
    up(d) {
      // SaaS Super-Admin: allow suspending/reactivating shops
      addColumnIfMissing(d, 'shops', 'active', 'INTEGER DEFAULT 1');
    },
  },
  {
    version: 4,
    up(d) {
      // Phase 5: Local Print Agent pairing, printer mapping, and print job queue
      addColumnIfMissing(d, 'shops', 'auto_print', 'INTEGER DEFAULT 0');
      addColumnIfMissing(d, 'shops', 'agent_token_hash', 'TEXT');
      addColumnIfMissing(d, 'shops', 'agent_last_seen', 'INTEGER');
      addColumnIfMissing(d, 'shops', 'agent_printers', "TEXT DEFAULT '[]'");
      addColumnIfMissing(d, 'shops', 'printer_map', "TEXT DEFAULT '{}'");

      d.exec(`
        CREATE TABLE IF NOT EXISTS print_jobs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          shop_id INTEGER NOT NULL,
          order_id INTEGER NOT NULL,
          document_id INTEGER NOT NULL,
          printer_name TEXT DEFAULT '',
          copies INTEGER DEFAULT 1,
          duplex INTEGER DEFAULT 0,
          color INTEGER DEFAULT 0,
          size TEXT DEFAULT 'A4',
          orientation TEXT DEFAULT 'auto',
          page_range TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'queued',
          error TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_print_jobs_shop_status ON print_jobs(shop_id, status, id);
        CREATE INDEX IF NOT EXISTS idx_print_jobs_order ON print_jobs(order_id);
      `);
    },
  },
  {
    version: 5,
    up(d) {
      // SaaS Super-Admin live settings (activation code, super-admin password hash)
      d.exec(`
        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT,
          updated_at TEXT DEFAULT (datetime('now'))
        );
      `);
    },
  },
];

export function runMigrations(d) {
  const current = d.pragma('user_version', { simple: true }) || 0;
  for (const m of MIGRATIONS) {
    if (m.version > current) {
      d.transaction(() => {
        m.up(d);
        d.pragma(`user_version = ${m.version}`);
      })();
    }
  }
  return d.pragma('user_version', { simple: true }) || 0;
}
