import type { Severity } from './types.ts';
import { fmtInr, mean } from './util.ts';

/** Compact month-end metrics stored per company for history, alerts and benchmarks. */
export interface Metrics {
  period: string; // YYYY-MM
  sales: number; netProfit: number; grossMargin: number; cmPct: number; opPct: number; fcPct: number;
  fixedMonthly: number; dso: number | null; dio: number | null; dpo: number | null;
  cashRunway: number | null; deRatio: number | null; cash: number;
  topCustShare: number | null; overdueShare: number | null; deadStockShare: number | null;
  salesGrowth: number | null; score: number | null; shortfallWeek: number | null;
}

export interface Alert { key: string; severity: Severity; title: string; detail: string; metric?: string }

/** Rules run on the newest metrics against the previous few months. */
export function evaluateAlerts(cur: Metrics, prior: Metrics[]): Alert[] {
  const out: Alert[] = [];
  const last3 = prior.slice(-3);
  const avg = (f: (m: Metrics) => number | null) => { const v = last3.map(f).filter((x): x is number => x != null); return v.length ? mean(v) : null; };
  const dsoPrev = avg((m) => m.dso);
  if (cur.dso != null && dsoPrev != null && cur.dso - dsoPrev >= 10) out.push({ key: 'dso-slip', severity: 'warning', title: 'Collections are slipping', detail: `Customers now take ${Math.round(cur.dso)} days to pay on average, up from ${Math.round(dsoPrev)}.`, metric: 'dso' });
  const cmPrev = avg((m) => m.cmPct);
  if (cmPrev != null && cmPrev - cur.cmPct >= 0.03) out.push({ key: 'margin-drop', severity: 'warning', title: 'Contribution margin has dropped', detail: `Down ${((cmPrev - cur.cmPct) * 100).toFixed(1)} points to ${(cur.cmPct * 100).toFixed(1)}%.`, metric: 'cmPct' });
  const fxPrev = avg((m) => m.fixedMonthly);
  if (fxPrev != null && fxPrev > 0 && cur.fixedMonthly / fxPrev - 1 >= 0.1) out.push({ key: 'fixed-up', severity: 'warning', title: 'Fixed costs jumped', detail: `Monthly fixed costs are ${fmtInr(cur.fixedMonthly)} vs a recent average of ${fmtInr(fxPrev)}.`, metric: 'fixedMonthly' });
  const salesPrev = avg((m) => m.sales);
  if (salesPrev != null && salesPrev > 0 && cur.sales / salesPrev - 1 <= -0.15) out.push({ key: 'sales-drop', severity: 'critical', title: 'Sales fell sharply', detail: `This month's sales of ${fmtInr(cur.sales)} are ${Math.round((1 - cur.sales / salesPrev) * 100)}% below the recent average.`, metric: 'sales' });
  if (cur.cashRunway != null && cur.cashRunway < 2) out.push({ key: 'cash-low', severity: cur.cashRunway < 1 ? 'critical' : 'warning', title: 'Cash runway is short', detail: `Cash covers only ${cur.cashRunway.toFixed(1)} months of fixed costs.`, metric: 'cashRunway' });
  if (cur.shortfallWeek != null) out.push({ key: 'cash-shortfall', severity: 'critical', title: `Cash forecast goes negative in week ${cur.shortfallWeek}`, detail: 'See the 13-week cash forecast for the weeks and the collections that could fix it.' });
  if (cur.overdueShare != null && cur.overdueShare > 0.4) out.push({ key: 'overdue-high', severity: 'warning', title: 'Over 40% of receivables are overdue', detail: `${Math.round(cur.overdueShare * 100)}% of customer dues are past their credit period.`, metric: 'overdueShare' });
  if (cur.topCustShare != null && cur.topCustShare > 0.35) out.push({ key: 'conc-high', severity: 'warning', title: 'One customer is more than 35% of sales', detail: `Top customer share is ${Math.round(cur.topCustShare * 100)}%.`, metric: 'topCustShare' });
  if (cur.deadStockShare != null && cur.deadStockShare > 0.2) out.push({ key: 'dead-stock', severity: 'warning', title: 'Dead stock above 20% of inventory', detail: `${Math.round(cur.deadStockShare * 100)}% of stock value has not sold in six months.`, metric: 'deadStockShare' });
  if (cur.netProfit < 0 && prior.length && prior[prior.length - 1].netProfit >= 0) out.push({ key: 'turned-loss', severity: 'critical', title: 'The business slipped into a loss', detail: `Net result for the period is ${fmtInr(cur.netProfit)}.`, metric: 'netProfit' });
  return out;
}

/* ───────────── benchmarks ───────────── */

export interface BenchMetricDef { key: keyof Metrics; label: string; higherIsBetter: boolean; pct: boolean }
export const BENCH_METRICS: BenchMetricDef[] = [
  { key: 'grossMargin', label: 'Gross margin', higherIsBetter: true, pct: true },
  { key: 'cmPct', label: 'Contribution margin', higherIsBetter: true, pct: true },
  { key: 'opPct', label: 'Operating margin', higherIsBetter: true, pct: true },
  { key: 'fcPct', label: 'Fixed cost % of sales', higherIsBetter: false, pct: true },
  { key: 'dso', label: 'Days to collect (DSO)', higherIsBetter: false, pct: false },
  { key: 'dio', label: 'Days of stock (DIO)', higherIsBetter: false, pct: false },
  { key: 'dpo', label: 'Days to pay suppliers (DPO)', higherIsBetter: true, pct: false },
  { key: 'cashRunway', label: 'Cash runway (months)', higherIsBetter: true, pct: false },
  { key: 'deRatio', label: 'Debt / equity', higherIsBetter: false, pct: false },
  { key: 'salesGrowth', label: 'Sales growth', higherIsBetter: true, pct: true },
  { key: 'topCustShare', label: 'Top-customer share', higherIsBetter: false, pct: true }
];

export interface BenchmarkRow { key: string; label: string; mine: number | null; p25: number; median: number; p75: number; n: number; standing: 'top quartile' | 'above median' | 'below median' | 'bottom quartile' | 'n/a'; pct: boolean }

export const MIN_PEERS = 5;

/** Anonymous peer comparison. Returns null unless at least MIN_PEERS other companies contribute. */
export function benchmark(mine: Metrics, peers: Metrics[]): BenchmarkRow[] | null {
  if (peers.length < MIN_PEERS) return null;
  const q = (arr: number[], p: number) => { const s = [...arr].sort((a, b) => a - b); const i = (s.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
  const rows: BenchmarkRow[] = [];
  for (const d of BENCH_METRICS) {
    const vals = peers.map((p) => p[d.key] as number | null).filter((v): v is number => v != null && Number.isFinite(v));
    if (vals.length < MIN_PEERS) continue;
    const me = mine[d.key] as number | null;
    const p25 = q(vals, 0.25), median = q(vals, 0.5), p75 = q(vals, 0.75);
    let standing: BenchmarkRow['standing'] = 'n/a';
    if (me != null) {
      const good = d.higherIsBetter ? me : -me;
      const g = (v: number) => (d.higherIsBetter ? v : -v);
      standing = good >= g(d.higherIsBetter ? p75 : p25) ? 'top quartile' : good >= g(median) ? 'above median' : good >= g(d.higherIsBetter ? p25 : p75) ? 'below median' : 'bottom quartile';
    }
    rows.push({ key: d.key as string, label: d.label, mine: me, p25, median, p75, n: vals.length, standing, pct: d.pct });
  }
  return rows;
}
