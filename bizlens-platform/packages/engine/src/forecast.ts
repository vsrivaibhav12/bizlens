import { BooksIndex } from './books.ts';
import { computeBS } from './bs.ts';
import { analyseCustomers, collectionCurve, type CollectionBucket } from './customers.ts';
import { classifyCosts, splitCosts } from './classify.ts';
import { monthlyPL } from './pl.ts';
import type { OwnerModel } from './owner.ts';
import { addDays, addMonths, clamp, daysBetween, fmtInr, mean, monthEnd, monthOf, monthRange, ols, std, sum } from './util.ts';
import type { ClassOverride, Finding } from './types.ts';

export interface SeriesForecast { point: number[]; low: number[]; high: number[]; method: string }

/** Forecast a monthly series: seasonal when ≥24 months of history, damped trend otherwise, with P10/P90 bands. */
export function forecastSeries(values: number[], horizon = 12): SeriesForecast {
  const n = values.length;
  if (n === 0) return { point: Array(horizon).fill(0), low: Array(horizon).fill(0), high: Array(horizon).fill(0), method: 'no data' };
  if (n < 4) { const m = mean(values); const s = std(values); return { point: Array(horizon).fill(m), low: Array(horizon).fill(m - 1.28 * s), high: Array(horizon).fill(m + 1.28 * s), method: 'average (too little history for a trend)' }; }
  const seasonal = n >= 24;
  let idx: number[] = Array(12).fill(1);
  let deseason = values;
  if (seasonal) {
    const overall = mean(values);
    const buckets: number[][] = Array.from({ length: 12 }, () => []);
    values.forEach((v, i) => buckets[i % 12].push(v));
    const raw = buckets.map((b) => (overall !== 0 ? mean(b) / overall : 1));
    const norm = mean(raw) || 1;
    idx = raw.map((r) => r / norm);
    deseason = values.map((v, i) => (idx[i % 12] !== 0 ? v / idx[i % 12] : v));
  }
  const x = deseason.map((_, i) => i);
  const fit = ols(x, deseason);
  const fitted = x.map((i) => fit.a + fit.b * i);
  const resid = deseason.map((v, i) => v - fitted[i]);
  const sd = std(resid);
  const point: number[] = [], low: number[] = [], high: number[] = [];
  let damp = 0;
  for (let h = 1; h <= horizon; h++) {
    damp += 0.85 ** h; // damped trend accumulation
    const level = fit.a + fit.b * (n - 1) + fit.b * damp;
    const s = seasonal ? idx[(n + h - 1) % 12] : 1;
    const p = level * s;
    const band = 1.28 * sd * Math.sqrt(1 + h * 0.08) * (seasonal ? s : 1);
    point.push(p); low.push(p - band); high.push(p + band);
  }
  return { point, low, high, method: seasonal ? 'seasonal trend (24+ months of history)' : 'damped linear trend (less than 24 months of history, so no seasonality)' };
}

export interface Forecast12 {
  months: string[]; history: { months: string[]; sales: number[]; profit: number[] };
  sales: SeriesForecast; profit: SeriesForecast;
  annualSales: number; annualProfit: number;
  runRate: { ytdSales: number; priorYtdSales: number | null; changePct: number | null; message: string } | null;
  drivers: { name: string; kind: 'customer' | 'product'; last3: number; next3: number; changePct: number }[];
  findings: Finding[];
}

export function forecast12(ix: BooksIndex, from: string, to: string, overrides: ClassOverride[] = [], owner?: OwnerModel): Forecast12 {
  const mp = monthlyPL(ix, from, to);
  const cls = classifyCosts(ix, from, to, overrides);
  const split = splitCosts(cls, ix, from, to);
  const salesTot = sum(mp.sales);
  const vcRatio = salesTot > 0 ? split.variable / salesTot : 0.7;
  const recentFixed = (() => {
    const t = Math.min(3, mp.months.length);
    let f = 0;
    for (const c of cls) if (c.cls !== 'variable') {
      const arr = mp.byLedger[c.ledger]; if (!arr) continue;
      const fixedShare = c.cls === 'semi' ? 1 - c.varShare : 1;
      f += mean(arr.slice(-t)) * fixedShare;
    }
    return f;
  })();
  const sales = forecastSeries(mp.sales, 12);
  const clampLow = (a: number[]) => a.map((v) => Math.max(0, v));
  sales.point = clampLow(sales.point); sales.low = clampLow(sales.low); sales.high = clampLow(sales.high);
  const taxRate = owner && owner.profitBeforeTax > 0 ? owner.tax / owner.profitBeforeTax : 0;
  const otherM = owner ? owner.otherIncome / owner.months : 0;
  const prof = owner
    ? (s: number) => { const pbt = s * owner.contributionMargin - owner.perMonth.fixed + otherM; return pbt > 0 ? pbt * (1 - taxRate) : pbt; }
    : (s: number) => s * (1 - vcRatio) - recentFixed;
  const profit: SeriesForecast = { point: sales.point.map(prof), low: sales.low.map(prof), high: sales.high.map(prof), method: sales.method };
  const lastMonth = mp.months[mp.months.length - 1];
  const months = Array.from({ length: 12 }, (_, i) => addMonths(lastMonth, i + 1));

  let runRate: Forecast12['runRate'] = null;
  if (mp.months.length >= 13) {
    const last = mp.months.length;
    const k = Math.min(last - 12, ((Number(to.slice(5, 7)) - 4 + 12) % 12) + 1); // months elapsed in the Apr–Mar financial year
    const ytd = sum(mp.sales.slice(last - k)), prior = sum(mp.sales.slice(last - k - 12, last - 12));
    if (prior > 0) {
      const ch = ytd / prior - 1;
      runRate = { ytdSales: ytd, priorYtdSales: prior, changePct: ch, message: `Sales this financial year so far are ${Math.abs(ch * 100).toFixed(1)}% ${ch >= 0 ? 'ahead of' : 'behind'} the same months last year.` };
    }
  }

  // per-driver outlook (top customers and products by recent sales)
  const drivers: Forecast12['drivers'] = [];
  const byCustomer = new Map<string, number[]>();
  const byItem = new Map<string, number[]>();
  const mi = new Map(mp.months.map((m, i) => [m, i]));
  for (const v of ix.posted) {
    const i = mi.get(monthOf(v.date)); if (i == null) continue;
    if (v.baseType === 'sales' && v.party) {
      const net = -sum(v.entries.filter((e) => ix.kindOf(e.ledger) === 'sales').map((e) => e.amount));
      (byCustomer.get(v.party) ?? byCustomer.set(v.party, Array(mp.months.length).fill(0)).get(v.party)!)[i] += net;
      for (const l of v.inventory) (byItem.get(l.item) ?? byItem.set(l.item, Array(mp.months.length).fill(0)).get(l.item)!)[i] += l.amount;
    }
  }
  const addDrivers = (m: Map<string, number[]>, kind: 'customer' | 'product') => {
    const top = [...m.entries()].sort((a, b) => sum(b[1]) - sum(a[1])).slice(0, 6);
    for (const [name, arr] of top) {
      const f = forecastSeries(arr, 3);
      const last3 = sum(arr.slice(-3)), next3 = sum(f.point.map((x) => Math.max(0, x)));
      drivers.push({ name, kind, last3, next3, changePct: last3 > 0 ? next3 / last3 - 1 : 0 });
    }
  };
  addDrivers(byCustomer, 'customer'); addDrivers(byItem, 'product');

  const findings: Finding[] = [];
  const annualProfit = sum(profit.point), annualSales = sum(sales.point);
  if (annualProfit < 0) findings.push({ id: 'fc-loss', area: 'forecast', severity: 'critical', title: 'Forecast shows a loss over the next 12 months', impact: -annualProfit, detail: `At current trends, sales of ${fmtInr(annualSales)} would not cover costs (${fmtInr(annualProfit)}).`, action: 'Run the decision simulator with price, cost and growth levers.' });
  if (runRate && (runRate.changePct ?? 0) < -0.05) findings.push({ id: 'fc-behind', area: 'forecast', severity: 'warning', title: 'Sales are behind last year', impact: Math.abs(runRate.ytdSales - (runRate.priorYtdSales ?? 0)), detail: runRate.message, action: 'Look at which customers/products are driving the gap (Drivers table).' });
  return { months, history: { months: mp.months, sales: mp.sales, profit: mp.result }, sales, profit, annualSales, annualProfit, runRate, drivers, findings };
}

/* ───────────── 13-week cash forecast ───────────── */

export interface WeekRow {
  week: number; start: string; end: string; opening: number;
  inflowExisting: number; inflowNew: number;
  outSuppliersExisting: number; outSuppliersNew: number; outFixed: number; outTaxes: number; outDebt: number; outOther: number;
  net: number; closing: number;
}
export interface Cash13 {
  asOf: string; openingCash: number; weeks: WeekRow[];
  minCash: number; minWeek: number; firstShortfallWeek: number | null;
  collectionsAtRisk: number; topCollectionRisks: { customer: string; amount: number; expected: string; probability: number }[];
  assumptions: string[]; findings: Finding[];
  /** how collection probabilities were set: from this business's own history, or a stated default */
  collectionBasis: { curve: CollectionBucket[]; usedDefault: boolean };
  /** same plan under tougher assumptions: slower payers, lower collection odds, 10% lower sales */
  conservative?: { weeks: { week: number; closing: number }[]; minCash: number; minWeek: number; firstShortfallWeek: number | null; assumptions: string[] };
}
export interface Cash13Options { weeks?: number; minCashBuffer?: number; plannedCapex?: { week: number; amount: number; label?: string }[]; drawingsPerMonth?: number; principalPerMonth?: number; committedPerMonth?: number }

export function cashForecast13(ix: BooksIndex, from: string, to: string, overrides: ClassOverride[] = [], opts: Cash13Options = {}): Cash13 {
  const base = build13(ix, from, to, overrides, opts, 'base');
  const c = build13(ix, from, to, overrides, opts, 'conservative');
  base.conservative = { weeks: c.weeks.map((w) => ({ week: w.week, closing: w.closing })), minCash: c.minCash, minWeek: c.minWeek, firstShortfallWeek: c.firstShortfallWeek, assumptions: [
    'Customers pay 15 days later than their own history',
    'Overdue bills are collected at the lower end of what history supports',
    'New sales are 10% below the recent run-rate'
  ] };
  return base;
}

function build13(ix: BooksIndex, from: string, to: string, overrides: ClassOverride[], opts: Cash13Options, scen: 'base' | 'conservative'): Cash13 {
  const W = opts.weeks ?? 13;
  const { books } = ix;
  const asOf = books.asOf;
  const bs = computeBS(ix, asOf);
  const openingCash = bs.cash + bs.bank;
  const cust = analyseCustomers(ix, from, to);
  const lagByCustomer = new Map(cust.rows.map((r) => [r.name, Math.max(0, (r.avgDaysToPay ?? r.creditPeriod) - r.creditPeriod)]));
  const lagAll = (() => { const w = cust.rows.filter((r) => r.avgDaysToPay != null); return w.length ? sum(w.map((r) => Math.max(0, r.avgDaysToPay! - r.creditPeriod) * r.sales)) / Math.max(1, sum(w.map((r) => r.sales))) : 0; })();
  const mp = monthlyPL(ix, from, to);
  const cls = classifyCosts(ix, from, to, overrides);
  const salesF = forecastSeries(mp.sales, 4);
  const monthlySales = Math.max(0, mean(salesF.point.slice(0, 3))) * (scen === 'conservative' ? 0.9 : 1);
  const salesTot = sum(mp.sales);
  const split = splitCosts(cls, ix, from, to);
  const vcRatio = salesTot > 0 ? clamp(split.variable / salesTot, 0, 1.2) : 0.7;
  const weeks: WeekRow[] = Array.from({ length: W }, (_, i) => ({ week: i + 1, start: addDays(asOf, i * 7 + 1), end: addDays(asOf, i * 7 + 7), opening: 0, inflowExisting: 0, inflowNew: 0, outSuppliersExisting: 0, outSuppliersNew: 0, outFixed: 0, outTaxes: 0, outDebt: 0, outOther: 0, net: 0, closing: 0 }));
  const weekOf = (date: string) => { const d = daysBetween(asOf, date); return d <= 0 ? 0 : Math.min(W + 5, Math.floor((d - 1) / 7)); };
  const place = (date: string, amt: number, field: keyof WeekRow) => { const w = weekOf(date); if (w < W) (weeks[w][field] as number) += amt; };

  // existing receivables
  const risks: Cash13['topCollectionRisks'] = [];
  let atRisk = 0;
  const curve = collectionCurve(cust.outcomes, asOf);
  const PRIOR = [1, 1, 0.8, 0.6, 0.3]; // used only for buckets with too little history
  let usedDefault = false;
  const probFor = (overdueDays: number) => {
    let i = 0; for (let k = 0; k < curve.length; k++) if (overdueDays >= curve[k].minOverdue) i = k;
    const b = curve[i];
    if (b.p == null) { usedDefault = true; return scen === 'conservative' ? Math.max(0, PRIOR[i] - 0.15) : PRIOR[i]; }
    return scen === 'conservative' ? b.low ?? b.p : b.p;
  };
  const bills = books.pendingBills.filter((b) => b.amount > 0 && !b.isAdvance);
  const dso = (() => { const days = Math.max(30, daysBetween(from, to)); return salesTot > 0 ? (bs.receivables / salesTot) * days : 30; })();
  if (bills.length) {
    for (const b of bills) {
      const due = b.dueDate ?? addDays(b.billDate ?? asOf, b.creditPeriodDays ?? 30);
      const lag = (lagByCustomer.get(b.ledger) ?? lagAll) + (scen === 'conservative' ? 15 : 0);
      let expected = addDays(due, Math.round(lag));
      const overdueDays = daysBetween(due, asOf);
      let prob = 1;
      const pEmp = overdueDays > 0 ? probFor(overdueDays) : 1;
      if (expected <= asOf) expected = addDays(asOf, 7 + Math.min(35, Math.round(Math.max(0, overdueDays) / 3)));
      prob = overdueDays > 30 ? pEmp : 1;
      place(expected, b.amount * prob, 'inflowExisting');
      if (prob < 1) { atRisk += b.amount * (1 - prob); risks.push({ customer: b.ledger, amount: b.amount, expected, probability: prob }); }
    }
  } else {
    for (const r of cust.rows) if (r.outstanding > 0) {
      const expected = addDays(asOf, Math.round(Math.max(7, (r.avgDaysToPay ?? dso) / 2)));
      place(expected, r.outstanding, 'inflowExisting');
    }
  }
  // new sales collected after DSO
  const weeklySales = monthlySales / 4.345;
  const dsoLag = Math.round(dso) + (scen === 'conservative' ? 15 : 0);
  for (let w = 0; w < W; w++) {
    const saleDate = addDays(asOf, w * 7 + 4);
    place(addDays(saleDate, dsoLag), weeklySales, 'inflowNew');
  }
  // existing payables
  const pbills = books.pendingBills.filter((b) => b.amount < 0 && !b.isAdvance);
  const purchases = sum(mp.purchases) + sum(mp.directExp);
  const dpo = (() => { const days = Math.max(30, daysBetween(from, to)); return purchases > 0 ? (bs.payables / purchases) * days : 30; })();
  if (pbills.length) for (const b of pbills) {
    const due = b.dueDate ?? addDays(b.billDate ?? asOf, b.creditPeriodDays ?? 30);
    place(due <= asOf ? addDays(asOf, 7) : due, -b.amount, 'outSuppliersExisting');
  } else if (bs.payables > 0) place(addDays(asOf, Math.round(dpo / 2)), bs.payables, 'outSuppliersExisting');
  // new purchases paid after DPO
  const weeklyVar = monthlySales * vcRatio / 4.345;
  for (let w = 0; w < W; w++) place(addDays(addDays(asOf, w * 7 + 4), Math.round(dpo)), weeklyVar, 'outSuppliersNew');

  // fixed costs on their usual day of the month
  const recent = Math.min(3, mp.months.length);
  for (const c of cls) {
    if (c.cls === 'variable' || c.cls === 'depreciation' || c.cls === 'ignore' || c.tags.includes('noncash') || c.tags.includes('ignore')) continue;
    const arr = mp.byLedger[c.ledger]; if (!arr) continue;
    const monthly = mean(arr.slice(-recent)) * (c.cls === 'semi' ? 1 - c.varShare : 1);
    if (monthly <= 0) continue;
    const days = ix.vouchersFor(c.ledger, from, to).filter((x) => x.amount > 0).map((x) => ({ d: Number(x.v.date.slice(8)), w: x.amount }));
    const day = days.length ? Math.round(sum(days.map((x) => x.d * x.w)) / sum(days.map((x) => x.w))) : 5;
    for (let mo = 0; mo <= Math.ceil(W / 4.3) + 1; mo++) {
      const ym = addMonths(monthOf(asOf), mo);
      const date = `${ym}-${String(clamp(day, 1, 28)).padStart(2, '0')}`;
      if (date > asOf && daysBetween(asOf, date) <= W * 7) place(date, monthly, c.tags.includes('interest') || c.cls === 'interest' ? 'outDebt' : c.tags.includes('tax') ? 'outTaxes' : 'outFixed');
    }
  }
  // GST / duties on the 20th
  if (bs.dutiesTaxes > 0) for (let mo = 0; mo <= 4; mo++) {
    const date = `${addMonths(monthOf(asOf), mo)}-20`;
    if (date > asOf && daysBetween(asOf, date) <= W * 7) { place(date, mo === 0 ? bs.dutiesTaxes : bs.dutiesTaxes * 0.5, 'outTaxes'); break; }
  }
  // loan principal + owner commitments
  const monthsN = Math.max(1, mp.months.length);
  const ownerPrincipal = opts.principalPerMonth ?? 0;
  const ownerCommitted = opts.committedPerMonth ?? 0;
  if (ownerPrincipal > 0) {
    for (let mo = 0; mo <= Math.ceil(W / 4.3); mo++) {
      const date = `${addMonths(monthOf(asOf), mo)}-05`;
      if (date > asOf && daysBetween(asOf, date) <= W * 7) place(date, ownerPrincipal, 'outDebt');
    }
  } else {
    for (const l of bs.lines.longTermBorrowings ?? []) {
      const repaid = Math.max(0, ix.movement(l.ledger, from, to));
      const emi = repaid / monthsN;
      if (emi <= 0) continue;
      for (let mo = 0; mo <= Math.ceil(W / 4.3); mo++) {
        const date = `${addMonths(monthOf(asOf), mo)}-05`;
        if (date > asOf && daysBetween(asOf, date) <= W * 7) place(date, emi, 'outDebt');
      }
    }
  }
  if (ownerCommitted > 0) {
    for (let mo = 0; mo <= Math.ceil(W / 4.3); mo++) {
      const date = `${addMonths(monthOf(asOf), mo)}-10`;
      if (date > asOf && daysBetween(asOf, date) <= W * 7) place(date, ownerCommitted, 'outOther');
    }
  }

  // owner-declared commitments
  for (const cx of opts.plannedCapex ?? []) if (cx.week >= 1 && cx.week <= W) weeks[cx.week - 1].outOther += cx.amount;
  if ((opts.drawingsPerMonth ?? 0) > 0) for (let mo = 0; mo <= Math.ceil(W / 4.3); mo++) {
    const date = `${addMonths(monthOf(asOf), mo)}-10`;
    if (date > asOf && daysBetween(asOf, date) <= W * 7) place(date, opts.drawingsPerMonth!, 'outOther');
  }
  let cash = openingCash, minCash = openingCash, minWeek = 0, firstShort: number | null = null;
  const buffer = opts.minCashBuffer ?? 0;
  for (const w of weeks) {
    w.opening = cash;
    w.net = w.inflowExisting + w.inflowNew - w.outSuppliersExisting - w.outSuppliersNew - w.outFixed - w.outTaxes - w.outDebt - w.outOther;
    cash += w.net; w.closing = cash;
    if (cash < minCash) { minCash = cash; minWeek = w.week; }
    if (firstShort == null && cash < buffer) firstShort = w.week;
  }
  const findings: Finding[] = [];
  if (firstShort != null) findings.push({ id: 'cash-shortfall', area: 'cash', severity: 'critical', title: `Cash may run short in week ${firstShort}`, impact: Math.max(0, buffer - minCash), detail: `Lowest projected balance ${fmtInr(minCash)} in week ${minWeek}, based on pending bills, customers' actual payment habits and your usual fixed-cost dates.`, action: 'Plan for a short-term funding line, or revisit the timing of large payments and purchases.' });
  if (atRisk > openingCash * 0.2 && atRisk > 50000) findings.push({ id: 'cash-risk-collections', area: 'cash', severity: 'warning', title: `${fmtInr(atRisk)} of expected collections is doubtful`, impact: atRisk, detail: 'These bills are long overdue and were discounted in the forecast.', action: 'Treat these receipts as uncertain in your cash plan, and review the terms offered to these customers.' });
  return {
    asOf, openingCash, weeks, minCash, minWeek, firstShortfallWeek: firstShort,
    collectionsAtRisk: atRisk, topCollectionRisks: risks.sort((a, b) => b.amount - a.amount).slice(0, 8),
    assumptions: [
      `Existing receivables collected on due date plus each customer's own average delay (${Math.round(lagAll)} days overall)`,
      `New sales at ${fmtInr(monthlySales)}/month, collected after ${dsoLag} days (current DSO)`,
      `Suppliers paid on due date; new purchases at ${(vcRatio * 100).toFixed(0)}% of sales paid after ${Math.round(dpo)} days`,
      'Fixed costs fall on the day of month they were usually paid; GST/duties on the 20th; loan EMIs from past repayments',
      usedDefault ? 'Some overdue bills have too little history to estimate collection odds, so a stated default was used for them' : 'Collection odds for overdue bills come from this business’s own payment history',
      ...((opts.plannedCapex?.length ?? 0) ? ['Planned equipment purchases are included as entered'] : []), ...((opts.drawingsPerMonth ?? 0) > 0 ? ['Owner withdrawals are included as entered'] : [])
    ], collectionBasis: { curve, usedDefault }, findings
  };
}

/* ───────────── Budget vs actual ───────────── */

export interface BudgetLine { ledger?: string; metric?: 'sales' | 'netprofit'; month: string; amount: number }
export interface VarianceRow { label: string; budget: number; actual: number; variance: number; favourable: boolean }
export interface BudgetVariance {
  rows: VarianceRow[]; totals: { budget: number; actual: number; variance: number };
  explanation: string; drivers: VarianceRow[];
}

export function budgetVsActual(ix: BooksIndex, budgets: BudgetLine[], from: string, to: string): BudgetVariance {
  const mp = monthlyPL(ix, from, to);
  const mi = new Map(mp.months.map((m, i) => [m, i]));
  const agg = new Map<string, { budget: number; actual: number; income: boolean }>();
  const bump = (label: string, income: boolean, b: number, a: number) => { const x = agg.get(label) ?? { budget: 0, actual: 0, income }; x.budget += b; x.actual += a; agg.set(label, x); };
  for (const b of budgets) {
    const i = mi.get(b.month); if (i == null) continue;
    if (b.ledger) {
      const arr = mp.byLedger[b.ledger];
      const kind = ix.kindOf(b.ledger);
      bump(b.ledger, kind === 'sales' || kind.endsWith('_inc'), b.amount, arr ? arr[i] : 0);
    } else if (b.metric === 'sales') bump('Sales', true, b.amount, mp.sales[i]);
    else if (b.metric === 'netprofit') bump('Net profit', true, b.amount, mp.result[i]);
  }
  const rows: VarianceRow[] = [...agg.entries()].map(([label, x]) => {
    const variance = x.actual - x.budget;
    return { label, budget: x.budget, actual: x.actual, variance, favourable: x.income ? variance >= 0 : variance <= 0 };
  }).sort((a, b) => Math.abs(b.variance) - Math.abs(a.variance));
  const drivers = rows.filter((r) => r.label !== 'Net profit' && r.label !== 'Sales').slice(0, 5);
  const np = rows.find((r) => r.label === 'Net profit');
  const explanation = np
    ? `Net profit is ${fmtInr(Math.abs(np.variance))} ${np.favourable ? 'ahead of' : 'behind'} budget. Biggest movers: ${drivers.slice(0, 3).map((d) => `${d.label} (${d.variance >= 0 ? '+' : ''}${fmtInr(d.variance)})`).join(', ') || 'n/a'}.`
    : `${rows.length} budget lines compared. Biggest movers: ${drivers.slice(0, 3).map((d) => `${d.label} (${d.variance >= 0 ? '+' : ''}${fmtInr(d.variance)})`).join(', ') || 'n/a'}.`;
  return { rows, totals: { budget: sum(rows.map((r) => r.budget)), actual: sum(rows.map((r) => r.actual)), variance: sum(rows.map((r) => r.variance)) }, explanation, drivers };
}

export { monthEnd, monthRange };
