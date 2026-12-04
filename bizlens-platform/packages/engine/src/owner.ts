import { BooksIndex } from './books.ts';
import type { Classification } from './classify.ts';
import { computePL, type PL } from './pl.ts';
import type { CostTag } from './types.ts';
import { monthEnd, monthOf, monthRange, monthsExact, round, sum } from './util.ts';

/**
 * The owner-friendly financial model.
 *   Sales − Variable costs = Contribution
 *   Contribution − Fixed costs + Other income = Profit (before tax)
 *   Tax is shown below profit, never inside the two cost buckets.
 * Every expense ledger lands in exactly one bucket (or is ignored / tax), so the buckets always reconcile to total costs.
 */
export interface OwnerCostLine {
  ledger: string; bucket: 'variable' | 'fixed'; amount: number; variable: number; fixed: number;
  tags: CostTag[]; confidence: number; source: 'auto' | 'manual'; reason: string; total: number;
}

export interface OwnerModel {
  from: string; to: string; months: number;
  sales: number; otherIncome: number;
  variable: number; fixed: number; totalCosts: number;
  /** stock movement (opening − closing) already included inside `variable` */
  stockAdjustment: number;
  contribution: number; contributionMargin: number;
  profitBeforeTax: number; tax: number; profit: number; profitMargin: number;
  interest: number; nonCash: number; oneOff: number; ignored: number;
  profitBeforeInterest: number;
  /** profit + non-cash costs. Not total cash movement: working capital, capex, principal and drawings are in the cash bridge. */
  cashProfit: number;
  perMonth: { sales: number; variable: number; fixed: number; fixedCash: number; contribution: number; profit: number };
  /** per ₹100 of sales */
  per100: { variable: number; fixed: number; tax: number; profit: number; otherIncome: number };
  breakEven: {
    salesPerMonth: number | null; cashSalesPerMonth: number | null; marginOfSafety: number | null; dayReached: number | null;
    avgSalesPerMonth: number; monthlyFixed: number; monthlyFixedCash: number;
    /** share of cost value (by amount) whose bucket is a guess rather than owner-confirmed */
    unconfirmedShare: number;
    /** ledgers whose bucket most changes the break-even if the guess is wrong */
    sensitivity: { ledger: string; amount: number; breakEvenIfFlipped: number | null; delta: number | null }[];
  };
  lines: OwnerCostLine[];
  /** tie back to the statement: profit − ignored must equal Tally-style net profit */
  reconciliation: { statementNetProfit: number; ownerProfit: number; ignored: number; difference: number };
  lumpy: { ledger: string; share: number; month: string }[];
  stockEstimated: boolean;
}

const NONCASH_NAME = /depreciation|amortis|amortiz|provision|written off|write.?off/i;

export function computeOwner(ix: BooksIndex, cls: Classification[], from: string, to: string, pl: PL = computePL(ix, from, to)): OwnerModel {
  const lines: OwnerCostLine[] = [];
  let variable = 0, fixed = 0, tax = 0, ignored = 0, interest = 0, nonCash = 0, oneOff = 0, nonCashFixed = 0;
  for (const c of cls) {
    const amt = ix.movement(c.ledger, from, to);
    if (Math.abs(amt) < 0.005) continue;
    if (c.tags.includes('ignore')) { ignored += amt; continue; }
    if (c.tags.includes('tax')) { tax += amt; continue; }
    const v = c.bucket === 'variable' ? amt * (c.cls === 'semi' ? c.varShare : 1) : 0;
    const f = amt - v;
    variable += v; fixed += f;
    if (c.tags.includes('interest')) interest += amt;
    if (c.tags.includes('noncash')) { nonCash += amt; nonCashFixed += f; }
    if (c.tags.includes('oneoff')) oneOff += amt;
    lines.push({ ledger: c.ledger, bucket: c.bucket, amount: amt, variable: v, fixed: f, tags: c.tags, confidence: c.confidence, source: c.source, reason: c.reason, total: amt });
  }
  const stockAdjustment = pl.openingStock - pl.closingStock;
  variable += stockAdjustment;
  const sales = pl.revenue;
  const otherIncome = pl.directIncome + pl.indirectIncome;
  const contribution = sales - variable;
  const profitBeforeTax = contribution - fixed + otherIncome;
  const profit = profitBeforeTax - tax;
  const nM = monthsExact(from, to);
  const monthlyFixed = fixed / nM, monthlyFixedCash = (fixed - nonCashFixed) / nM;
  const cm = sales > 0 ? contribution / sales : 0;
  const avgSales = sales / nM;
  const beSales = cm > 0 ? monthlyFixed / cm : null;
  const beCash = cm > 0 ? monthlyFixedCash / cm : null;

  // How much of the break-even rests on guesses, and which guess matters most?
  const guess = lines.filter((l) => l.source === 'auto' && l.confidence < 0.8 && Math.abs(l.amount) > 0);
  const totalCost = variable - stockAdjustment + fixed;
  const unconfirmedShare = totalCost > 0 ? sum(guess.map((l) => Math.abs(l.amount))) / totalCost : 0;
  const sensitivity = guess.map((l) => {
    const flipV = l.bucket === 'fixed' ? l.amount : -l.variable; // moving it to the other bucket
    const v2 = variable + flipV, f2 = fixed - flipV;
    const cm2 = sales > 0 ? (sales - v2) / sales : 0;
    const be2 = cm2 > 0 ? f2 / nM / cm2 : null;
    return { ledger: l.ledger, amount: l.amount, breakEvenIfFlipped: be2 == null ? null : round(be2), delta: be2 != null && beSales != null ? round(be2 - beSales) : null };
  }).sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0)).slice(0, 5);

  // Ledgers posted in one lump (annual depreciation, provisions): monthly profit is then unreliable.
  const months = monthRange(monthOf(from), monthOf(to));
  const lumpy: OwnerModel['lumpy'] = [];
  if (months.length >= 6) {
    for (const l of lines) {
      if (!(l.tags.includes('noncash') || NONCASH_NAME.test(l.ledger) || l.tags.includes('oneoff'))) continue;
      const mm = ix.monthlyMovement(l.ledger);
      const vals = months.map((m) => mm.get(m) ?? 0);
      const tot = sum(vals.map((x) => Math.abs(x)));
      if (tot < 1) continue;
      const peak = Math.max(...vals.map((x) => Math.abs(x)));
      if (peak / tot > 0.5) lumpy.push({ ledger: l.ledger, share: peak / tot, month: months[vals.findIndex((x) => Math.abs(x) === peak)] });
    }
  }

  const per100 = sales > 0
    ? { variable: variable / sales * 100, fixed: fixed / sales * 100, tax: tax / sales * 100, profit: profit / sales * 100, otherIncome: otherIncome / sales * 100 }
    : { variable: 0, fixed: 0, tax: 0, profit: 0, otherIncome: 0 };
  const statement = pl.netProfit;
  return {
    from, to, months: nM, sales, otherIncome, variable, fixed, totalCosts: variable + fixed, stockAdjustment,
    contribution, contributionMargin: cm, profitBeforeTax, tax, profit, profitMargin: sales > 0 ? profit / sales : 0,
    interest, nonCash, oneOff, ignored, profitBeforeInterest: profitBeforeTax + interest, cashProfit: profit + nonCash,
    perMonth: { sales: avgSales, variable: variable / nM, fixed: monthlyFixed, fixedCash: monthlyFixedCash, contribution: contribution / nM, profit: profit / nM },
    per100,
    breakEven: {
      salesPerMonth: beSales, cashSalesPerMonth: beCash, marginOfSafety: beSales != null && avgSales > 0 ? (avgSales - beSales) / avgSales : null,
      dayReached: beSales != null && avgSales > 0 && beSales <= avgSales ? Math.max(1, Math.ceil(beSales / (avgSales / 30))) : null,
      avgSalesPerMonth: avgSales, monthlyFixed, monthlyFixedCash, unconfirmedShare, sensitivity
    },
    lines: lines.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)),
    reconciliation: { statementNetProfit: statement, ownerProfit: profit, ignored, difference: profit - ignored - statement },
    lumpy, stockEstimated: false
  };
}

/** Loan payment cover = (profit + interest + non-cash) ÷ (interest + scheduled principal). */
export function loanCover(m: OwnerModel, principal: number): { value: number | null; obligations: number; earnings: number } {
  const earnings = m.profit + m.interest + m.nonCash;
  const obligations = m.interest + principal;
  return { value: obligations > 0 ? earnings / obligations : null, obligations, earnings };
}

/** Legacy single-class code for an owner-model treatment, so older analyses (cash bridge, bank view) keep adding back non-cash costs. */
export function toLegacyCls(bucket: 'variable' | 'fixed', varShare: number, tags: CostTag[]): 'variable' | 'fixed' | 'semi' | 'interest' | 'depreciation' | 'ignore' {
  if (tags.includes('ignore')) return 'ignore';
  if (tags.includes('interest')) return 'interest';
  if (tags.includes('noncash')) return 'depreciation';
  if (bucket === 'variable') return varShare < 0.999 ? 'semi' : 'variable';
  return 'fixed';
}

/** Cash runway on committed cash costs only — assumes sales stop; variable costs fall away. */
export function runway(cash: number, m: OwnerModel, principalPerMonth: number, otherCommittedPerMonth = 0) {
  const committed = m.perMonth.fixedCash + principalPerMonth + otherCommittedPerMonth;
  return { months: committed > 0 ? Math.max(0, cash) / committed : null, committedPerMonth: committed, basis: 'If sales stopped today: fixed cash costs + loan principal + other committed payments. Variable costs are assumed to stop.' };
}

/* ───────────── monthly series (with an estimated stock movement) ───────────── */

export interface OwnerMonthly {
  months: string[];
  sales: number[]; variable: number[]; fixed: number[]; otherIncome: number[]; contribution: number[]; profit: number[];
  contributionMargin: (number | null)[];
  stockEstimated: boolean;
  /** monthly amount per cost ledger (largest 20), for sparklines */
  ledgerSeries: Record<string, number[]>;
  /** false for a month that is not fully inside the data (usually the current month): never compare it with whole months */
  complete: boolean[];
  /** months whose profit is distorted by lumpy postings */
  unevenMonths: string[];
}

/**
 * Month-by-month owner model. Tally only values stock at period end, so the monthly stock movement is estimated
 * from inventory vouchers at weighted-average cost, then calibrated so the months add up to the actual period movement.
 */
export function monthlyOwner(ix: BooksIndex, cls: Classification[], from: string, to: string): OwnerMonthly {
  const months = monthRange(monthOf(from), monthOf(to));
  const idx = new Map(months.map((m, i) => [m, i]));
  const n = months.length;
  const z = () => months.map(() => 0);
  const sales = z(), variable = z(), fixed = z(), otherIncome = z();
  for (const l of ix.ledgersOfKind('sales')) { const mm = ix.monthlyMovement(l); months.forEach((m, i) => { sales[i] -= mm.get(m) ?? 0; }); }
  for (const l of ix.ledgersOfKind('direct_inc', 'indirect_inc')) { const mm = ix.monthlyMovement(l); months.forEach((m, i) => { otherIncome[i] -= mm.get(m) ?? 0; }); }
  for (const c of cls) {
    if (c.tags.includes('ignore') || c.tags.includes('tax')) continue;
    const mm = ix.monthlyMovement(c.ledger);
    const vs = c.bucket === 'variable' ? (c.cls === 'semi' ? c.varShare : 1) : 0;
    months.forEach((m, i) => { const a = mm.get(m) ?? 0; variable[i] += a * vs; fixed[i] += a * (1 - vs); });
  }

  // estimated stock movement
  const pl = computePL(ix, from, to);
  const actualAdj = pl.openingStock - pl.closingStock;
  const items = new Map<string, { q: number; v: number }>();
  for (const s of ix.books.stock) items.set(s.name, { q: s.openingQty, v: s.openingValue });
  const adj = z(), lastBuy = new Map<string, number>();
  let anyInventory = false;
  const vouchers = [...ix.posted].filter((v) => v.inventory.length && v.date >= from && v.date <= to).sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const v of vouchers) {
    const i = idx.get(monthOf(v.date)); if (i == null) continue;
    for (const l of v.inventory) {
      anyInventory = true;
      const it = items.get(l.item) ?? { q: 0, v: 0 }; items.set(l.item, it);
      // weighted-average cost; when the running balance is unusable (oversold, or value drifted) fall back to the last purchase rate
      const avg = it.q > 0 && it.v > 0 ? it.v / it.q : (lastBuy.get(l.item) ?? 0);
      if (v.baseType === 'purchase') { it.q += l.qty; it.v += l.amount; adj[i] -= l.amount; if (l.qty > 0) lastBuy.set(l.item, l.amount / l.qty); }
      else if (v.baseType === 'sales') { const cost = l.qty * avg; it.q -= l.qty; it.v -= cost; adj[i] += cost; }
      else if (v.baseType === 'creditnote') { const cost = l.qty * avg; it.q += l.qty; it.v += cost; adj[i] -= cost; }
      else if (v.baseType === 'debitnote') { it.q -= l.qty; it.v -= l.amount; adj[i] += l.amount; }
      if (it.q <= 0 || it.v < 0) { it.q = Math.max(0, it.q); it.v = it.q > 0 ? Math.max(0, it.v) : 0; }
    }
  }
  // adj[i] = −(stock added) + (stock consumed) = −(change in stock value), i.e. opening − closing for the month.
  let estimated = false;
  if (anyInventory && n > 0) {
    // purchases are already in `variable` as cash cost; the stock adjustment turns purchases into cost of sales
    const drift = actualAdj - sum(adj);
    for (let i = 0; i < n; i++) variable[i] += adj[i] + drift / n;
    estimated = true;
  } else if (n > 0 && Math.abs(actualAdj) > 0.5) {
    for (let i = 0; i < n; i++) variable[i] += actualAdj / n;
    estimated = true;
  }
  const contribution = months.map((_, i) => sales[i] - variable[i]);
  const profit = months.map((_, i) => contribution[i] - fixed[i] + otherIncome[i]);
  const model = computeOwner(ix, cls, from, to, pl);
  return {
    months, sales, variable, fixed, otherIncome, contribution, profit,
    contributionMargin: months.map((_, i) => (sales[i] > 0 ? contribution[i] / sales[i] : null)),
    complete: months.map((m) => monthEnd(m) <= to && `${m}-01` >= from),
    ledgerSeries: Object.fromEntries(cls.filter((c) => !c.tags.includes('ignore') && !c.tags.includes('tax')).sort((a, b) => Math.abs(b.total) - Math.abs(a.total)).slice(0, 20).map((c) => [c.ledger, months.map((m) => ix.monthlyMovement(c.ledger).get(m) ?? 0)])),
    stockEstimated: estimated, unevenMonths: [...new Set(model.lumpy.map((l) => l.month))]
  };
}
