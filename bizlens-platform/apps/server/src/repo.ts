import type { Books, ClassOverride, ManualPeriod, Voucher, PendingBill, StockItemDef, LedgerDef, GroupDef, BudgetLine } from '@bizlens/engine';
import { analyseTally, evaluateAlerts, metricsHistory, type Bundle, type BooksIndex, type Metrics } from '@bizlens/engine';
import type { Db } from './db.ts';

export interface CompanyRow {
  id: number; org_id: number; name: string; source: 'tally' | 'manual'; industry: string; tally_company: string | null;
  books_from: string | null; books_to: string | null; as_of: string | null; data_version: number; last_sync_at: string | null;
  sync_requested: boolean; settings: Record<string, any>;
}

export async function getCompany(db: Db, id: number): Promise<CompanyRow | null> {
  return (await db.query<CompanyRow>('SELECT * FROM companies WHERE id=$1', [id]))[0] ?? null;
}

export async function loadBooks(db: Db, c: CompanyRow): Promise<Books | null> {
  if (!c.books_from || !c.books_to) return null;
  const [groups, ledgers, vouchers, bills, stock] = await Promise.all([
    db.query<{ name: string; parent: string | null }>('SELECT name, parent FROM ledger_groups WHERE company_id=$1', [c.id]),
    db.query<any>('SELECT name, parent, opening, reported_closing, gstin, credit_period FROM ledgers WHERE company_id=$1', [c.id]),
    db.query<any>('SELECT id, date, type, base_type, number, party, narration, cancelled, optional, entries, inventory FROM vouchers WHERE company_id=$1 ORDER BY date, id', [c.id]),
    db.query<any>('SELECT ledger, ref, bill_date, due_date, credit_days, amount, is_advance FROM pending_bills WHERE company_id=$1', [c.id]),
    db.query<any>('SELECT name, unit, opening_qty, opening_value, closing_qty, closing_value FROM stock_items WHERE company_id=$1', [c.id])
  ]);
  return {
    company: c.tally_company ?? c.name, from: c.books_from, to: c.books_to, asOf: c.as_of ?? c.books_to,
    groups: groups as GroupDef[],
    ledgers: ledgers.map((l): LedgerDef => ({ name: l.name, parent: l.parent, opening: l.opening, reportedClosing: l.reported_closing, gstin: l.gstin, creditPeriodDays: l.credit_period })),
    vouchers: vouchers.map((v): Voucher => ({ id: v.id, date: v.date, type: v.type, baseType: v.base_type, number: v.number ?? '', party: v.party, narration: v.narration ?? '', cancelled: v.cancelled, optional: v.optional, entries: v.entries, inventory: v.inventory })),
    pendingBills: bills.map((b): PendingBill => ({ ledger: b.ledger, ref: b.ref, billDate: b.bill_date, dueDate: b.due_date, creditPeriodDays: b.credit_days, amount: b.amount, isAdvance: b.is_advance })),
    stock: stock.map((s): StockItemDef => ({ name: s.name, unit: s.unit, openingQty: s.opening_qty, openingValue: s.opening_value, closingQty: s.closing_qty, closingValue: s.closing_value }))
  };
}

export async function loadOverrides(db: Db, companyId: number): Promise<ClassOverride[]> {
  const rows = await db.query<{ ledger: string; cls: string; var_share: number | null; tags: string[] | null }>('SELECT ledger, cls, var_share, tags FROM cost_class WHERE company_id=$1', [companyId]);
  return rows.map((r) => ({ ledger: r.ledger, cls: r.cls as ClassOverride['cls'], varShare: r.var_share ?? undefined, tags: (r.tags ?? undefined) as ClassOverride['tags'] }));
}

export async function loadBudgets(db: Db, companyId: number): Promise<BudgetLine[]> {
  const rows = await db.query<{ month: string; key: string; amount: number }>('SELECT month, key, amount FROM budgets WHERE company_id=$1', [companyId]);
  return rows.map((r) => (r.key.startsWith('#') ? { metric: r.key.slice(1) as 'sales' | 'netprofit', month: r.month, amount: r.amount } : { ledger: r.key, month: r.month, amount: r.amount }));
}

export async function loadManualPeriods(db: Db, companyId: number): Promise<ManualPeriod[]> {
  const rows = await db.query<any>('SELECT id, period_end, label, months, inputs FROM manual_periods WHERE company_id=$1 ORDER BY period_end', [companyId]);
  return rows.map((r) => ({ id: r.id, periodEnd: r.period_end, label: r.label, months: r.months, inputs: r.inputs }));
}

/* ───────────── analysis cache ───────────── */

interface CacheEntry { ix: BooksIndex; bundle: Bundle; books: Books }
const cache = new Map<string, CacheEntry>();
export function cacheKey(c: CompanyRow, extra: string) { return `${c.id}:${c.data_version}:${extra}`; }
export function cached(key: string) { return cache.get(key); }
export function remember(key: string, e: CacheEntry) {
  cache.set(key, e);
  if (cache.size > 12) cache.delete(cache.keys().next().value as string);
}
export function forget(companyId: number) { for (const k of [...cache.keys()]) if (k.startsWith(`${companyId}:`)) cache.delete(k); }

export async function getAnalysis(db: Db, c: CompanyRow, range?: { from?: string; to?: string }): Promise<CacheEntry | null> {
  const [overrides] = await Promise.all([loadOverrides(db, c.id)]);
  const ovKey = JSON.stringify(overrides) + JSON.stringify(c.settings?.bank ?? {}) + JSON.stringify(c.settings?.owner ?? {}) + (range?.from ?? '') + (range?.to ?? '');
  const key = cacheKey(c, ovKey);
  const hit = cached(key);
  if (hit) return hit;
  const books = await loadBooks(db, c);
  if (!books) return null;
  const { ix, bundle } = analyseTally(books, { from: range?.from, to: range?.to, overrides, bank: c.settings?.bank, owner: c.settings?.owner });
  const e = { ix, bundle, books };
  remember(key, e);
  return e;
}

/* ───────────── snapshots + alerts (after each sync) ───────────── */

export async function refreshSnapshots(db: Db, c: CompanyRow) {
  const fresh = (await getCompany(db, c.id))!;
  const e = await getAnalysis(db, fresh);
  if (!e) return;
  const overrides = await loadOverrides(db, c.id);
  const hist: Metrics[] = metricsHistory(e.ix, overrides);
  // newest month carries the full-analysis metrics (overdue share, dead stock, cash shortfall)
  if (hist.length) hist[hist.length - 1] = { ...hist[hist.length - 1], ...e.bundle.metrics, period: hist[hist.length - 1].period };
  await db.tx(async (t) => {
    await t.query('DELETE FROM metric_snapshots WHERE company_id=$1', [c.id]);
    for (const m of hist) await t.query('INSERT INTO metric_snapshots (company_id, period, industry, metrics) VALUES ($1,$2,$3,$4)', [c.id, m.period, fresh.industry, JSON.stringify(m)]);
  });
  if (hist.length >= 2) {
    const cur = hist[hist.length - 1];
    for (const a of evaluateAlerts(cur, hist.slice(0, -1))) {
      await db.query('INSERT INTO alerts (company_id, key, period, severity, title, detail) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (company_id, key, period) DO NOTHING', [c.id, a.key, cur.period, a.severity, a.title, a.detail]);
    }
  }
}

/** Metrics for manual companies come from the saved periods. */
export async function storeManualSnapshots(db: Db, c: CompanyRow, metrics: Metrics[]) {
  await db.tx(async (t) => {
    await t.query('DELETE FROM metric_snapshots WHERE company_id=$1', [c.id]);
    for (const m of metrics) await t.query('INSERT INTO metric_snapshots (company_id, period, industry, metrics) VALUES ($1,$2,$3,$4)', [c.id, m.period, c.industry, JSON.stringify(m)]);
  });
  if (metrics.length >= 2) {
    const cur = metrics[metrics.length - 1];
    for (const a of evaluateAlerts(cur, metrics.slice(0, -1))) {
      await db.query('INSERT INTO alerts (company_id, key, period, severity, title, detail) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (company_id, key, period) DO NOTHING', [c.id, a.key, cur.period, a.severity, a.title, a.detail]);
    }
  }
}
