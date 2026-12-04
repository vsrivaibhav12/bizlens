import { BooksIndex, reconcile, type ReconcileResult } from './books.ts';
import { computeBS, toClassicInputs, type BS } from './bs.ts';
import { cashBridge, cashBridgeFindings, type CashBridge } from './cashbridge.ts';
import { classifyCosts, type Classification } from './classify.ts';
import { computeOwner, loanCover, monthlyOwner, runway, type OwnerModel, type OwnerMonthly } from './owner.ts';
import { breakEvenDays, computeReport, computeScore, DEFAULT_THRESHOLDS, rate, wcCycle, type Report, type Score, type Thresholds } from './classic.ts';
import { analyseCustomers, type CustomerAnalysis } from './customers.ts';
import { bankReadiness, type BankParams, type BankReadiness } from './bank.ts';
import { cashForecast13, forecast12, type Cash13, type Forecast12 } from './forecast.ts';
import { healthSections, type HealthView } from './health.ts';
import { classicFindings, rank } from './insights.ts';
import { findLeakage } from './leakage.ts';
import { computePL, monthlyPL, type MonthlyPL, type PL } from './pl.ts';
import { analyseProducts, priceVolumeMix, type ProductAnalysis, type PVM } from './products.ts';
import { analyseStock, type StockAnalysis } from './stock.ts';
import type { Metrics } from './alerts.ts';
import type { Books, ClassOverride, Finding } from './types.ts';
import { addDays, addMonths, daysBetween, monthOf, monthsInPeriod, round, sum } from './util.ts';

export interface AnalyseOptions {
  from?: string; to?: string;
  overrides?: ClassOverride[];
  thresholds?: Thresholds;
  bank?: BankParams;
  /** owner-supplied commitments (monthly): scheduled loan principal and other fixed payments */
  owner?: { principalPerMonth?: number; committedPerMonth?: number; financingRate?: number; plannedCapex?: { week: number; amount: number; label?: string }[]; drawingsPerMonth?: number };
}

export interface Bundle {
  company: string; from: string; to: string; months: number;
  reconcile: ReconcileResult;
  pl: PL; monthly: MonthlyPL;
  classification: Classification[];
  owner: OwnerModel; ownerMonthly: OwnerMonthly;
  loan: ReturnType<typeof loanCover> & { principalPerMonth: number; principalSource: 'owner' | 'inferred' };
  runway: ReturnType<typeof runway> & { cash: number };
  report: Report; score: Score; wc: ReturnType<typeof wcCycle>; breakEven: ReturnType<typeof breakEvenDays>;
  ratings: Record<string, { level: string; label: string }>;
  bs: BS; bridge: CashBridge;
  customers: CustomerAnalysis; products: ProductAnalysis; pvm: PVM;
  stock: StockAnalysis; bank: BankReadiness;
  cash13: Cash13; forecast: Forecast12;
  leakage: Finding[];
  findings: Finding[];
  metrics: Metrics;
  ageing: { ar: number[]; ap: number[] };
  healthView: HealthView;
  suppliers: { top1: number; top3: number; rows: { name: string; amount: number }[] } | null;
}

export function analyseTally(books: Books, opts: AnalyseOptions = {}): { ix: BooksIndex; bundle: Bundle } {
  const ix = new BooksIndex(books);
  const from = opts.from ?? books.from, to = opts.to ?? books.to;
  const thr = opts.thresholds ?? DEFAULT_THRESHOLDS;
  const ov = opts.overrides ?? [];
  const rec = reconcile(ix);
  const pl = computePL(ix, from, to), monthly = monthlyPL(ix, from, to);
  const classification = classifyCosts(ix, from, to, ov);
  const { inputs, extra } = toClassicInputs(ix, from, to, ov);
  const report = computeReport(inputs);
  // cash runway for Tally companies uses cash fixed costs (excludes depreciation)
  if (extra.fixedCashPerMonth > 0) report.health.cashRunway = report.bs.cash / extra.fixedCashPerMonth;
  const owner = computeOwner(ix, classification, from, to, pl);
  const ownerMonthly = monthlyOwner(ix, classification, from, to);
  owner.stockEstimated = ownerMonthly.stockEstimated;
  const wc = wcCycle(report, pl.purchases + pl.directExpenses);
  const breakEven = breakEvenDays(report);
  const vcRatio = owner.sales > 0 ? owner.variable / owner.sales : 0.7;
  const customers = analyseCustomers(ix, from, to, { businessSales: pl.revenue, variableCostRatio: vcRatio, costOfDebt: opts.owner?.financingRate ?? wc.debtRate });
  if (customers.rows.length) {
    report.health.topCust = Math.round(customers.concentration.top3 * 100) || null;
  }
  const bills = billAgeing(books, ix, to);
  const ageingOf = (b: number[]) => ({ d0_30: b[0], d31_60: b[1], d61_90: b[2], d90p: b[3] });
  if (bills.ar.some((x) => x > 0)) report.health.arAgeing = ageingOf(bills.ar);
  if (bills.ap.some((x) => x > 0)) report.health.apAgeing = ageingOf(bills.ap);
  const supp = supplierConcentration(books, from, to);
  if (supp) report.health.topSupp = Math.round(supp.top3 * 100);
  const score = computeScore(report);

  const products = analyseProducts(ix, from, to);
  // previous comparable period for price-volume-mix: same length, immediately before
  const nM = monthsInPeriod(from, to);
  const half = Math.max(1, Math.floor(nM / 2));
  const p1 = { from: `${addMonths(monthOf(to), -(half - 1))}-01`, to };
  const p0 = { from: `${addMonths(monthOf(p1.from), -half)}-01`, to: addDays(p1.from, -1) };
  const pvm = priceVolumeMix(ix, p0.from < from ? { from, to: addDays(p1.from, -1) } : p0, p1);
  const stock = analyseStock(ix, books.asOf);
  const bank = bankReadiness(ix, from, to, opts.bank, ov);
  const bs = computeBS(ix, to);
  const ownerIn = opts.owner ?? {};
  const principalSource = ownerIn.principalPerMonth != null ? 'owner' as const : 'inferred' as const;
  const principalPerMonth = ownerIn.principalPerMonth ?? bank.dscr.principalRepaid / owner.months;
  const loan = { ...loanCover(owner, principalPerMonth * owner.months), principalPerMonth, principalSource };
  const cashNow = bs.cash + bs.bank;
  const runwayInfo = { ...runway(cashNow, owner, principalPerMonth, ownerIn.committedPerMonth ?? 0), cash: cashNow };
  const bridge = cashBridge(ix, from, to, ov);
  const cash13 = cashForecast13(ix, from, to, ov, {
    plannedCapex: opts.owner?.plannedCapex, drawingsPerMonth: opts.owner?.drawingsPerMonth,
    principalPerMonth: opts.owner?.principalPerMonth, committedPerMonth: opts.owner?.committedPerMonth
  });
  const fc = forecast12(ix, from, to, ov, owner);
  const leakage = findLeakage(ix, from, to);

  const findings: Finding[] = rank([
    ...classicFindings(report, thr), ...cashBridgeFindings(bridge), ...customers.findings, ...products.findings,
    ...leakage, ...stock.findings, ...bank.findings, ...cash13.findings, ...fc.findings,
    ...(rec.status === 'differences' ? [{ id: 'data-mismatch', area: 'data', severity: 'warning' as const, title: `${rec.mismatches.length} ledger balance${rec.mismatches.length > 1 ? 's differ' : ' differs'} from Tally`, impact: 0, detail: 'Recomputed closing balances do not match Tally for some ledgers — see Data & Trust.' }] : [])
  ]);

  const salesM = monthly.sales;
  const growth = salesM.length >= 6 ? (sum(salesM.slice(-3)) / Math.max(1, sum(salesM.slice(0, 3)))) - 1 : null;
  const metrics: Metrics = {
    period: monthOf(to), sales: report.monthly.Rm, netProfit: pl.netProfit, grossMargin: pl.grossMargin, cmPct: report.monthly.cmPct, opPct: report.monthly.opPct,
    fcPct: report.monthly.fcPct, fixedMonthly: extra.fixedCashPerMonth, dso: wc.dso || null, dio: wc.dio || null, dpo: wc.dpo || null,
    cashRunway: report.health.cashRunway, deRatio: report.health.deRatio, cash: report.bs.cash,
    topCustShare: customers.rows.length ? customers.concentration.top1 : null,
    overdueShare: customers.totalOutstanding > 0 ? customers.totalOverdue / customers.totalOutstanding : null,
    deadStockShare: stock.available ? stock.deadShare : null, salesGrowth: growth, score: score.total, shortfallWeek: cash13.firstShortfallWeek
  };
  const ratings = {
    cashRunway: rate('cashRunway', report.health.cashRunway, thr), deRatio: rate('deRatio', report.health.deRatio, thr, { isDebtFree: report.health.isDebtFree }),
    icr: rate('icr', report.health.icr, thr, { isInterestFree: report.health.isInterestFree }), profit: rate('profit', report.monthly.opPct), mos: rate('mos', report.monthly.mosPct)
  };
  return { ix, bundle: { company: books.company, from, to, months: nM, reconcile: rec, pl, monthly, classification, owner, ownerMonthly, loan, runway: runwayInfo, report, score, wc, breakEven, ratings, bs, bridge, customers, products, pvm, stock, bank, cash13, forecast: fc, leakage, findings, metrics, ageing: bills, suppliers: supp, healthView: healthSections(report, thr) } };
}

export { round };

/** Open bills bucketed by age (days since bill date): receivables vs payables, taken from Tally's pending-bills report. */
export function billAgeing(books: Books, _ix: BooksIndex, asOf: string): { ar: number[]; ap: number[] } {
  const ar = [0, 0, 0, 0], ap = [0, 0, 0, 0];
  for (const b of books.pendingBills) {
    if (b.isAdvance || !b.billDate) continue;
    const age = daysBetween(b.billDate, asOf);
    const i = age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3;
    (b.amount >= 0 ? ar : ap)[i] += Math.abs(b.amount);
  }
  return { ar, ap };
}

/** Share of purchases going to the largest suppliers (by party on Purchase vouchers). */
export function supplierConcentration(books: Books, from: string, to: string): { top1: number; top3: number; rows: { name: string; amount: number }[] } | null {
  const per = new Map<string, number>();
  for (const v of books.vouchers) {
    if (v.cancelled || v.optional || v.baseType !== 'purchase' || !v.party || v.date < from || v.date > to) continue;
    const amt = Math.abs(v.entries.filter((e) => e.ledger === v.party).reduce((t, e) => t + e.amount, 0));
    per.set(v.party, (per.get(v.party) ?? 0) + amt);
  }
  const rows = [...per.entries()].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  const tot = rows.reduce((t, r) => t + r.amount, 0);
  if (!rows.length || tot <= 0) return null;
  return { top1: rows[0].amount / tot, top3: rows.slice(0, 3).reduce((t, r) => t + r.amount, 0) / tot, rows: rows.slice(0, 10) };
}
