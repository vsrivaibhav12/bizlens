import path from 'node:path';
import fs from 'node:fs';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  tx<T>(fn: (q: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  kind: 'pglite' | 'pg';
}

/** Production: DATABASE_URL → node-postgres. Dev/test: embedded PGlite (real Postgres in-process). */
export async function openDb(opts: { url?: string; dir?: string | null } = {}): Promise<Db> {
  const url = opts.url ?? process.env.DATABASE_URL;
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: url, max: 10 });
    const wrap = (c: { query: (s: string, p?: unknown[]) => Promise<{ rows: any[] }> }): Omit<Db, 'tx' | 'close' | 'kind'> => ({
      query: async (sql, params) => (await c.query(sql, params as unknown[])).rows,
      exec: async (sql) => { await c.query(sql); }
    });
    const db: Db = {
      kind: 'pg', ...wrap(pool),
      tx: async (fn) => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const r = await fn({ ...wrap(client), kind: 'pg', tx: (f) => f(db), close: async () => {} } as Db);
          await client.query('COMMIT');
          return r;
        } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
      },
      close: () => pool.end()
    };
    return db;
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = opts.dir === undefined ? process.env.BIZLENS_DATA_DIR ?? path.resolve(process.cwd(), 'data', 'pgdata') : opts.dir;
  if (dir) fs.mkdirSync(dir, { recursive: true });
  const pg = dir ? new PGlite(dir) : new PGlite();
  await pg.waitReady;
  const db: Db = {
    kind: 'pglite',
    query: async (sql, params) => (await pg.query(sql, params as any[])).rows as any[],
    exec: async (sql) => { await pg.exec(sql); },
    tx: async (fn) => pg.transaction(async (t) => fn({
      kind: 'pglite', query: async (sql, params) => (await t.query(sql, params as any[])).rows as any[],
      exec: async (sql) => { await t.exec(sql); }, tx: (f) => f(db), close: async () => {}
    } as Db)),
    close: () => pg.close()
  };
  return db;
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS orgs (id SERIAL PRIMARY KEY, name TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, org_id INT NOT NULL REFERENCES orgs(id), email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','advisor','client')), pw_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS companies (
  id SERIAL PRIMARY KEY, org_id INT NOT NULL REFERENCES orgs(id), name TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('tally','manual')), industry TEXT NOT NULL DEFAULT 'General',
  tally_company TEXT, tally_guid TEXT, books_from TEXT, books_to TEXT, as_of TEXT,
  data_version INT NOT NULL DEFAULT 0, last_sync_at TIMESTAMPTZ, sync_requested BOOLEAN NOT NULL DEFAULT false,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS company_members (company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (company_id, user_id));
CREATE TABLE IF NOT EXISTS agent_tokens (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, label TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_seen TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS sync_runs (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, started_at TIMESTAMPTZ NOT NULL DEFAULT now(), finished_at TIMESTAMPTZ, status TEXT NOT NULL DEFAULT 'running', window_from TEXT, window_to TEXT, mode TEXT, vouchers INT NOT NULL DEFAULT 0, note TEXT);
CREATE TABLE IF NOT EXISTS ledger_groups (company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, name TEXT NOT NULL, parent TEXT, sync_id INT, PRIMARY KEY (company_id, name));
CREATE TABLE IF NOT EXISTS ledgers (company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, name TEXT NOT NULL, parent TEXT NOT NULL, opening DOUBLE PRECISION NOT NULL DEFAULT 0, reported_closing DOUBLE PRECISION, gstin TEXT, credit_period INT, sync_id INT, PRIMARY KEY (company_id, name));
CREATE TABLE IF NOT EXISTS vouchers (
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, id TEXT NOT NULL, date TEXT NOT NULL, type TEXT NOT NULL, base_type TEXT NOT NULL,
  number TEXT, party TEXT, narration TEXT, cancelled BOOLEAN NOT NULL DEFAULT false, optional BOOLEAN NOT NULL DEFAULT false,
  entries JSONB NOT NULL, inventory JSONB NOT NULL DEFAULT '[]'::jsonb, sync_id INT, PRIMARY KEY (company_id, id));
CREATE INDEX IF NOT EXISTS vouchers_date ON vouchers (company_id, date);
CREATE TABLE IF NOT EXISTS pending_bills (company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, ledger TEXT NOT NULL, ref TEXT NOT NULL, bill_date TEXT, due_date TEXT, credit_days INT, amount DOUBLE PRECISION NOT NULL, is_advance BOOLEAN NOT NULL DEFAULT false, sync_id INT);
CREATE INDEX IF NOT EXISTS pending_company ON pending_bills (company_id);
CREATE TABLE IF NOT EXISTS stock_items (company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, name TEXT NOT NULL, unit TEXT, opening_qty DOUBLE PRECISION NOT NULL DEFAULT 0, opening_value DOUBLE PRECISION NOT NULL DEFAULT 0, closing_qty DOUBLE PRECISION NOT NULL DEFAULT 0, closing_value DOUBLE PRECISION NOT NULL DEFAULT 0, sync_id INT, PRIMARY KEY (company_id, name));
CREATE TABLE IF NOT EXISTS cost_class (company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, ledger TEXT NOT NULL, cls TEXT NOT NULL, var_share DOUBLE PRECISION, confirmed_by INT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (company_id, ledger));
CREATE TABLE IF NOT EXISTS manual_periods (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, period_end TEXT NOT NULL, label TEXT NOT NULL, months INT NOT NULL DEFAULT 1, inputs JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (company_id, period_end));
CREATE TABLE IF NOT EXISTS budgets (company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, month TEXT NOT NULL, key TEXT NOT NULL, amount DOUBLE PRECISION NOT NULL, PRIMARY KEY (company_id, month, key));
CREATE TABLE IF NOT EXISTS metric_snapshots (company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, period TEXT NOT NULL, industry TEXT NOT NULL, metrics JSONB NOT NULL, PRIMARY KEY (company_id, period));
CREATE TABLE IF NOT EXISTS alerts (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, key TEXT NOT NULL, period TEXT NOT NULL, severity TEXT NOT NULL, title TEXT NOT NULL, detail TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), acknowledged BOOLEAN NOT NULL DEFAULT false, UNIQUE (company_id, key, period));
CREATE TABLE IF NOT EXISTS actions (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, finding_id TEXT, title TEXT NOT NULL, advice TEXT, owner TEXT, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dropped')), metric_key TEXT, metric_before DOUBLE PRECISION, metric_after DOUBLE PRECISION, created_by INT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), done_at TIMESTAMPTZ);

CREATE TABLE IF NOT EXISTS goals (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, type TEXT NOT NULL, target DOUBLE PRECISION NOT NULL, baseline DOUBLE PRECISION NOT NULL, started_on TEXT NOT NULL, due_by TEXT, note TEXT, plan JSONB, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','done','dropped')), created_by INT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE agent_tokens ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS pairing_codes (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, code_hash TEXT NOT NULL UNIQUE, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE cost_class ADD COLUMN IF NOT EXISTS tags JSONB;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS verification JSONB;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS reasons JSONB;
CREATE TABLE IF NOT EXISTS stage_ledger_groups (LIKE ledger_groups INCLUDING ALL);
CREATE TABLE IF NOT EXISTS stage_ledgers (LIKE ledgers INCLUDING ALL);
CREATE TABLE IF NOT EXISTS stage_vouchers (LIKE vouchers INCLUDING ALL);
CREATE TABLE IF NOT EXISTS stage_pending_bills (LIKE pending_bills INCLUDING ALL);
CREATE TABLE IF NOT EXISTS stage_stock_items (LIKE stock_items INCLUDING ALL);
`;

export async function migrate(db: Db) { await db.exec(SCHEMA); }
