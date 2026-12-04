import { BooksIndex } from './books.ts';
import type { Bundle } from './analyse.ts';
import type { ManualBundle } from './manual.ts';
import { fmtInr, round, sum } from './util.ts';
import type { Finding } from './types.ts';

/** Everything the Home page shows, as plain data. The UI only renders this. */
export interface HomeData {
  asOf: string; periodLabel: string;
  glance: {
    salesPerMonth: number; profitPerMonth: number; cash: number;
    breakEvenSales: number | null; breakEvenDay: number | null; marginOfSafety: number | null;
    daysToCollect: number | null; goal: { title: string; progress: number } | null;
  };
  per100: { label: string; value: number; kind: 'variable' | 'fixed' | 'tax' | 'profit' | 'other' }[];
  /** deterministic explanations: arithmetic and templates only; they describe what moved, not why */
  changed: { text: string; tone: 'up' | 'down' | 'flat' | 'note' }[];
  attention: { id: string; area: string; title: string; detail: string; action?: string; impact: number; severity: Finding['severity'] }[];
  outlook: {
    expectedProfit: { low: number; mid: number; high: number } | null;
    lowestCash: number | null; lowestWeek: number | null; conservativeLowestCash: number | null; fundingGap: number;
    assumptions: string[]; summary: string;
    /** next 12 months, expected and a likely range */
    months: string[]; sales: { low: number[]; mid: number[]; high: number[] }; profit: { low: number[]; mid: number[]; high: number[] };
  };
  trend: { months: string[]; sales: number[]; profit: number[]; complete: boolean[] };
  caveats: string[];
}

const area = (f: Finding): string => {
  const a = f.area;
  if (['customers', 'concentration'].includes(a)) return 'customers';
  if (['products', 'leakage'].includes(a)) return a === 'leakage' ? 'costs' : 'products';
  if (a === 'stock') return 'stock';
  if (['cash', 'liquidity', 'forecast'].includes(a)) return 'cash';
  if (['leverage', 'bank'].includes(a)) return 'debt';
  return 'costs';
};
const SEV = { critical: 3, warning: 2, info: 1, positive: 0 } as const;

/** Compare the latest 3 COMPLETE months with the 3 before them. A part-month is never compared with whole months. */
export function whatChanged(ix: BooksIndex, b: Bundle): HomeData['changed'] {
  const om = b.ownerMonthly;
  const idx = om.months.map((_, i) => i).filter((i) => om.complete[i]);
  if (idx.length < 4) return [{ text: 'There are not enough complete months yet to say what has changed.', tone: 'note' }];
  const n = Math.min(3, Math.floor(idx.length / 2));
  const cur = idx.slice(-n), prev = idx.slice(-2 * n, -n);
  const S = (a: number[], ids: number[]) => sum(ids.map((i) => a[i]));
  const dSales = S(om.sales, cur) - S(om.sales, prev), dProfit = S(om.profit, cur) - S(om.profit, prev);
  const dVar = S(om.variable, cur) - S(om.variable, prev), dFix = S(om.fixed, cur) - S(om.fixed, prev);
  const pct = (d: number, base: number) => (Math.abs(base) > 0 ? ` (${d >= 0 ? '+' : '−'}${Math.abs(Math.round((d / Math.abs(base)) * 100))}%)` : '');
  const word = (d: number, up: string, down: string) => (d >= 0 ? up : down);
  const label = `the last ${n} months compared with the ${n} before`;
  const out: HomeData['changed'] = [];
  out.push({ tone: dSales >= 0 ? 'up' : 'down', text: `Sales ${word(dSales, 'rose', 'fell')} by ${fmtInr(Math.abs(dSales))}${pct(dSales, S(om.sales, prev))} in ${label}.` });
  const flat = Math.abs(dProfit) < Math.max(1, Math.abs(S(om.profit, prev))) * 0.02;
  out.push({ tone: flat ? 'flat' : dProfit >= 0 ? 'up' : 'down', text: flat ? 'Profit was about the same.' : `Profit ${word(dProfit, 'rose', 'fell')} by ${fmtInr(Math.abs(dProfit))}.` });
  if (dSales > 0 && dProfit < 0) out.push({ tone: 'note', text: `Sales grew but profit fell: variable costs went ${word(dVar, 'up', 'down')} ${fmtInr(Math.abs(dVar))} and fixed costs ${word(dFix, 'up', 'down')} ${fmtInr(Math.abs(dFix))}.` });
  else if (dSales < 0 && dProfit < 0 && dFix > 0) out.push({ tone: 'note', text: `Fixed costs rose by ${fmtInr(dFix)} while sales fell.` });
  // the cost ledgers that moved most (by value), without claiming a cause
  const moves = b.owner.lines.map((l) => {
    const mm = ix.monthlyMovement(l.ledger);
    const f = (ids: number[]) => sum(ids.map((i) => mm.get(om.months[i]) ?? 0));
    return { ledger: l.ledger, d: f(cur) - f(prev) };
  }).filter((x) => x.d > 0).sort((a, c) => c.d - a.d).slice(0, 2);
  if (moves.length && dProfit < 0) out.push({ tone: 'note', text: `The costs that grew most: ${moves.map((m) => `${m.ledger} (+${fmtInr(m.d)})`).join(', ')}.` });
  return out;
}

export function buildHome(ix: BooksIndex, b: Bundle, goal: { title: string; progress: number } | null = null): HomeData {
  const o = b.owner;
  const days = Math.max(1, Math.round(o.months * 30.4375));
  const w = b.customers.rows.filter((r) => r.avgDaysToPay != null);
  const paidSales = sum(w.map((r) => r.sales));
  const daysToCollect = paidSales > 0 ? sum(w.map((r) => r.avgDaysToPay! * r.sales)) / paidSales
    : b.customers.totalSales > 0 ? (b.customers.totalOutstanding / b.customers.totalSales) * days : null;

  const per100: HomeData['per100'] = [
    { label: 'Pays variable costs', value: o.per100.variable, kind: 'variable' },
    { label: 'Pays fixed costs', value: o.per100.fixed, kind: 'fixed' },
    ...(o.tax > 0 ? [{ label: 'Goes to tax', value: o.per100.tax, kind: 'tax' as const }] : []),
    { label: 'Remains as profit', value: o.per100.profit, kind: 'profit' },
    ...(o.otherIncome > 0 ? [{ label: 'Other income added', value: -o.per100.otherIncome, kind: 'other' as const }] : [])
  ];

  // attention: at most three, one per area, ranked by severity then rupee impact
  const cand: HomeData['attention'] = [];
  const be = o.breakEven;
  if (be.marginOfSafety != null && be.marginOfSafety < 0) cand.push({ id: 'below-be', area: 'costs', severity: 'critical', title: 'Sales are below the level needed to cover costs', detail: `You need about ${fmtInr(be.salesPerMonth!)} of sales a month; the recent rate is ${fmtInr(be.avgSalesPerMonth)}.`, action: 'Look at price, cost and sales levers in Decisions.', impact: (be.salesPerMonth! - be.avgSalesPerMonth) * 12 });
  else if (be.marginOfSafety != null && be.marginOfSafety < 0.1) cand.push({ id: 'thin-mos', area: 'costs', severity: 'warning', title: 'Little room before sales stop covering costs', detail: `Sales could fall only ${Math.round(be.marginOfSafety * 100)}% before you stop covering all costs.`, impact: 0 });
  if (b.loan.value != null && b.loan.value < 1.25) cand.push({ id: 'loan-cover', area: 'debt', severity: b.loan.value < 1 ? 'critical' : 'warning', title: `Loan payment cover is ${b.loan.value.toFixed(2)}×`, detail: `Earnings of ${fmtInr(b.loan.earnings)} against ${fmtInr(b.loan.obligations)} of interest and loan repayments. Lenders usually like 1.25× or more.`, impact: Math.max(0, b.loan.obligations * 1.25 - b.loan.earnings) });
  for (const f of [...b.customers.findings, ...b.products.findings, ...b.stock.findings, ...b.leakage, ...b.cash13.findings, ...b.forecast.findings]) {
    if (f.severity === 'positive' || f.area === 'data') continue;
    cand.push({ id: f.id, area: area(f), title: f.title, detail: f.detail, action: f.action, impact: f.impact, severity: f.severity });
  }
  cand.sort((a, c) => SEV[c.severity] - SEV[a.severity] || c.impact - a.impact);
  const seen = new Set<string>(); const attention: HomeData['attention'] = [];
  for (const c of cand) { if (seen.has(c.area)) continue; seen.add(c.area); attention.push(c); if (attention.length === 3) break; }

  // outlook on the owner model: expected sales × current margin − current fixed costs (+ other income, − tax at the current rate)
  const f = b.forecast;
  const cm = o.contributionMargin, otherM = o.otherIncome / o.months;
  const taxRate = o.profitBeforeTax > 0 ? o.tax / o.profitBeforeTax : 0;
  const at = (sales: number) => { const pbt = sales * cm - o.perMonth.fixed * 12 + otherM * 12; return pbt > 0 ? pbt * (1 - taxRate) : pbt; };
  const expected = f.annualSales > 0 ? { low: at(sum(f.sales.low)), mid: at(sum(f.sales.point)), high: at(sum(f.sales.high)) } : null;
  const c13 = b.cash13;
  const lowC = c13.conservative?.minCash ?? c13.minCash;
  const fundingGap = Math.max(0, -lowC);
  const pm = (s: number) => { const pbt = s * cm - o.perMonth.fixed + otherM; return pbt > 0 ? pbt * (1 - taxRate) : pbt; };
  const outlook: HomeData['outlook'] = {
    months: f.months, sales: { low: f.sales.low, mid: f.sales.point, high: f.sales.high }, profit: { low: f.sales.low.map(pm), mid: f.sales.point.map(pm), high: f.sales.high.map(pm) },
    expectedProfit: expected, lowestCash: c13.minCash, lowestWeek: c13.minWeek || null, conservativeLowestCash: c13.conservative?.minCash ?? null, fundingGap,
    assumptions: [...c13.assumptions.slice(0, 3), 'Profit outlook uses expected sales at your current contribution margin and fixed costs.'],
    summary: fundingGap > 0 ? `Cash could fall short by ${fmtInr(fundingGap)} in the next 13 weeks if customers pay slower.` : `Cash is expected to stay positive over the next 13 weeks; the lowest point is ${fmtInr(c13.minCash)}.`
  };

  const caveats: string[] = [];
  if (o.stockEstimated) caveats.push('Monthly stock movement is estimated from stock vouchers.');
  if (o.lumpy.length) caveats.push(`${o.lumpy.map((l) => l.ledger).slice(0, 2).join(' and ')} ${o.lumpy.length > 1 ? 'are' : 'is'} posted in one lump, so monthly profit can look uneven.`);
  if (o.breakEven.unconfirmedShare > 0.2) caveats.push(`${Math.round(o.breakEven.unconfirmedShare * 100)}% of costs are still guesses between fixed and variable; confirm them to firm up break-even.`);

  return {
    asOf: ix.books.asOf, periodLabel: `${o.from} to ${o.to}`,
    glance: { salesPerMonth: o.perMonth.sales, profitPerMonth: o.perMonth.profit, cash: b.runway.cash, breakEvenSales: be.salesPerMonth, breakEvenDay: be.dayReached, marginOfSafety: be.marginOfSafety, daysToCollect: daysToCollect == null ? null : round(daysToCollect, 0), goal },
    per100, changed: whatChanged(ix, b), attention, outlook,
    trend: { months: b.ownerMonthly.months, sales: b.ownerMonthly.sales, profit: b.ownerMonthly.profit, complete: b.ownerMonthly.complete },
    caveats
  };
}

/** Home for companies without Tally: same shape, built from the figures the owner entered. */
export function manualHome(m: ManualBundle): HomeData | null {
  if (!m.report) return null;
  const r = m.report.monthly;
  const profit = m.report.totals.actualPL / m.report.totals.M;
  const cm = r.Rm > 0 ? 1 - r.VCm / r.Rm : 0;
  const be = cm > 0 ? r.FCm / cm : null;
  const mos = be != null && r.Rm > 0 ? (r.Rm - be) / r.Rm : null;
  const hist = m.history;
  const changed: HomeData['changed'] = [];
  if (hist.length >= 2) {
    const a = hist[hist.length - 2], b = hist[hist.length - 1];
    const dS = b.salesMonthly - a.salesMonthly, dP = b.profitMonthly - a.profitMonthly;
    changed.push({ tone: dS >= 0 ? 'up' : 'down', text: `Monthly sales ${dS >= 0 ? 'rose' : 'fell'} by ${fmtInr(Math.abs(dS))} since ${a.label}.` });
    changed.push({ tone: dP >= 0 ? 'up' : 'down', text: `Monthly profit ${dP >= 0 ? 'rose' : 'fell'} by ${fmtInr(Math.abs(dP))}.` });
  } else changed.push({ tone: 'note', text: 'Add another period to see what has changed.' });
  const cand = m.findings.filter((f) => f.severity !== 'positive' && f.area !== 'data').map((f) => ({ id: f.id, area: area(f), title: f.title, detail: f.detail, action: f.action, impact: f.impact, severity: f.severity }));
  cand.sort((a, c) => SEV[c.severity] - SEV[a.severity] || c.impact - a.impact);
  const seen = new Set<string>(); const attention: HomeData['attention'] = [];
  for (const c of cand) { if (seen.has(c.area)) continue; seen.add(c.area); attention.push(c); if (attention.length === 3) break; }
  const pf = m.forecast?.profit;
  return {
    asOf: m.periodLabel, periodLabel: m.periodLabel,
    glance: { salesPerMonth: r.Rm, profitPerMonth: profit, cash: m.report.bs.cash, breakEvenSales: be, breakEvenDay: be != null && be <= r.Rm && r.Rm > 0 ? Math.max(1, Math.ceil(be / (r.Rm / 30))) : null, marginOfSafety: mos, daysToCollect: m.wc?.dso ? round(m.wc.dso, 0) : null, goal: null },
    per100: r.Rm > 0 ? [
      { label: 'Pays variable costs', value: (r.VCm / r.Rm) * 100, kind: 'variable' }, { label: 'Pays fixed costs', value: (r.FCm / r.Rm) * 100, kind: 'fixed' }, { label: 'Remains as profit', value: (profit / r.Rm) * 100, kind: 'profit' }
    ] : [],
    changed, attention,
    outlook: { months: [], sales: { low: [], mid: [], high: [] }, profit: { low: [], mid: [], high: [] }, expectedProfit: pf ? { low: sum(pf.low) * 2, mid: sum(pf.point) * 2, high: sum(pf.high) * 2 } : null, lowestCash: null, lowestWeek: null, conservativeLowestCash: null, fundingGap: 0, assumptions: ['Outlook extends your saved periods; weekly cash planning needs Tally data.'], summary: pf ? 'Outlook is based on the trend in your saved periods.' : 'Add at least 3 periods to see an outlook.' },
    trend: { months: hist.map((h) => h.periodEnd.slice(0, 7)), sales: hist.map((h) => h.salesMonthly), profit: hist.map((h) => h.profitMonthly), complete: hist.map(() => true) },
    caveats: ['These figures come from what was typed in, not from Tally.']
  };
}
