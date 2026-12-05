import type { Bundle } from './analyse.ts';
import type { BooksIndex } from './books.ts';
import { DEFAULT_THRESHOLDS, type Thresholds } from './classic.ts';
import { buildHome, manualHome, whatChanged } from './home.ts';
import type { ManualBundle } from './manual.ts';
import { fmtInr, fmtPct } from './util.ts';

/**
 * Plain-language explanations for each owner page. Rule-based and deterministic: every sentence is built from bundle
 * values, lists the figures it quotes (so tests can check them), and describes what moved, never why.
 */
export type PageKey = 'home' | 'costs' | 'customers' | 'products' | 'cash' | 'decisions';
export type FigureUnit = 'rupees' | 'rupeesPerMonth' | 'per100' | 'percent' | 'days' | 'times' | 'week';
/** Where a quoted figure can be opened down to its books: a total, a ledger or a stock item. */
export type FigureSource = { kind: 'figure'; key: string; label: string } | { kind: 'ledger'; name: string } | { kind: 'item'; name: string };
export interface FigureInfo { label: string; unit: FigureUnit; source?: FigureSource }
export interface StoryFigure extends Partial<FigureInfo> { key: string; value: number }
export interface StoryLine { text: string; figures: StoryFigure[]; tone?: 'good' | 'warn' | 'bad' }
export interface StoryAction { text: string; impactPerYear: number | null; page?: PageKey; basis: string }
export interface Slice { label: string; value: number; kind: 'variable' | 'fixed' | 'tax' | 'profit' | 'other' }
export interface CashLine { weeks: { week: number; closing: number }[]; minWeek: number; minCash: number }
export interface PageStory {
  key: PageKey; question: string; answer: StoryLine; meaning: StoryLine[]; actions: StoryAction[]; caveats: string[];
  /** page-specific chart data; absent means no chart */
  pie?: { title: string; slices: Slice[] };
  /** the cash page only: 13 week-end balances */
  cash?: CashLine;
}

export const QUESTIONS: Record<PageKey, string> = {
  home: 'How am I doing?', costs: 'Where does money go?', customers: 'Who pays me?',
  products: 'What sells?', cash: 'Will cash run short?', decisions: 'What if I…?'
};

/** Tests and callers resolve a quoted figure back to its bundle value. Ledger figures are rupees a month. */
export function figureValue(key: string, b: Bundle): number | null {
  const o = b.owner;
  const [head, arg] = [key.split(':')[0], key.slice(key.indexOf(':') + 1)];
  if (head === 'customerDays') return b.customers.rows.find((x) => x.name === arg)?.avgDaysToPay ?? null;
  if (head === 'customerLoss') { const r = b.customers.rows.find((x) => x.name === arg); return r ? -r.netContribution : null; }
  if (head === 'itemMargin') return b.products.rows.find((x) => x.item === arg)?.marginPct ?? null;
  if (head === 'itemShare') return b.products.rows.find((x) => x.item === arg)?.share ?? null;
  if (head === 'itemPrice') { const t = b.products.rows.find((x) => x.item === arg)?.priceTrend; return t == null ? null : Math.abs(t); }
  if (head === 'fixedLedger') { const l = o.lines.find((x) => x.ledger === arg); return l ? l.fixed / o.months : null; }
  if (head === 'variableLedger') { const l = o.lines.find((x) => x.ledger === arg); return l ? l.variable / o.months : null; }
  switch (key) {
    case 'salesPerMonth': return o.perMonth.sales;
    case 'profitPerMonth': return o.perMonth.profit;
    case 'variablePer100': return o.per100.variable;
    case 'fixedPer100': return o.per100.fixed;
    case 'taxPer100': return o.per100.tax;
    case 'profitPer100': return o.per100.profit;
    case 'costsPer100': return o.per100.variable + o.per100.fixed + o.per100.tax;
    case 'otherIncomePer100': return o.per100.otherIncome;
    case 'breakEvenSales': return o.breakEven.salesPerMonth;
    case 'marginOfSafety': return o.breakEven.marginOfSafety;
    case 'topCustomerShare': return b.customers.rows[0]?.shareOfSales ?? null;
    case 'totalOutstanding': return b.customers.totalOutstanding;
    case 'totalOverdue': return b.customers.totalOverdue;
    case 'top3Share': return b.customers.concentration.top3;
    case 'stockValue': return b.stock.totalValue;
    case 'deadValue': return b.stock.deadValue;
    case 'deadShare': return b.stock.deadShare;
    case 'excessValue': return b.stock.excessValue;
    case 'minCash': return b.cash13.minCash;
    case 'minWeek': return b.cash13.minWeek;
    case 'conservativeMinCash': return b.cash13.conservative?.minCash ?? null;
    case 'collectionsAtRisk': return b.cash13.collectionsAtRisk;
    case 'headroom': return b.bank.drawingPower.headroom;
    case 'loanCover': return b.loan.value;
    case 'tenPercentSales': return o.perMonth.contribution * 0.1;
    case 'onePercentPrice': return o.perMonth.sales * 0.01;
    default: return null;
  }
}

/** The house style: no em dashes in anything an owner reads. */
const tidy = (s: string) => s.replace(/\s+—\s+/g, ', ').replace(/—/g, '-');
/** What a quoted figure is called, how to write it and where it traces to. Null for a key the engine does not know. */
export function figureInfo(key: string): FigureInfo | null {
  const i = key.indexOf(':');
  if (i > 0) {
    const name = key.slice(i + 1);
    switch (key.slice(0, i)) {
      case 'customerDays': return { label: `Days ${name} takes to pay`, unit: 'days', source: { kind: 'ledger', name } };
      case 'customerLoss': return { label: `What ${name} costs you after credit`, unit: 'rupees', source: { kind: 'ledger', name } };
      case 'itemMargin': return { label: `Margin on ${name}`, unit: 'percent', source: { kind: 'item', name } };
      case 'itemShare': return { label: `${name} as a share of item sales`, unit: 'percent', source: { kind: 'item', name } };
      case 'itemPrice': return { label: `Price change on ${name}`, unit: 'percent', source: { kind: 'item', name } };
      case 'fixedLedger': return { label: `${name}, fixed part`, unit: 'rupeesPerMonth', source: { kind: 'ledger', name } };
      case 'variableLedger': return { label: `${name}, part that moves with sales`, unit: 'rupeesPerMonth', source: { kind: 'ledger', name } };
      default: return null;
    }
  }
  const money = (label: string, source?: FigureSource): FigureInfo => ({ label, unit: 'rupees', ...(source ? { source } : {}) });
  const month = (label: string, source?: FigureSource): FigureInfo => ({ label, unit: 'rupeesPerMonth', ...(source ? { source } : {}) });
  const rs = (label: string): FigureInfo => ({ label, unit: 'per100' });
  const pc = (label: string): FigureInfo => ({ label, unit: 'percent' });
  switch (key) {
    case 'salesPerMonth': return month('Sales', { kind: 'figure', key: 'revenue', label: 'Sales' });
    case 'profitPerMonth': return month('Profit after all costs and tax');
    case 'variablePer100': return rs('Costs that move with sales');
    case 'fixedPer100': return rs('Costs that stay the same');
    case 'taxPer100': return rs('Tax');
    case 'profitPer100': return rs('Left as profit');
    case 'costsPer100': return rs('All costs and tax');
    case 'otherIncomePer100': return rs('Other income');
    case 'breakEvenSales': return month('Sales needed to cover all costs');
    case 'marginOfSafety': return pc('How far sales could fall before you make a loss');
    case 'topCustomerShare': return pc('Biggest customer as a share of sales');
    case 'totalOutstanding': return money('Owed to you', { kind: 'figure', key: 'receivables', label: 'Owed to you' });
    case 'totalOverdue': return money('Past its credit period');
    case 'top3Share': return pc('Top 3 customers as a share of sales');
    case 'stockValue': return money('Stock held', { kind: 'figure', key: 'inventory', label: 'Stock' });
    case 'deadValue': return money('Stock not sold in 6 months');
    case 'deadShare': return pc('Share of stock not sold in 6 months');
    case 'excessValue': return money('Stock beyond 90 days of sales');
    case 'minCash': return money('Lowest cash in the next 13 weeks');
    case 'minWeek': return { label: 'Week of the lowest cash', unit: 'week' };
    case 'conservativeMinCash': return money('Lowest cash if customers pay slower');
    case 'collectionsAtRisk': return money('Collections that may arrive late');
    case 'headroom': return money('Bank limit not yet used');
    case 'loanCover': return { label: 'Earnings compared with loan payments', unit: 'times' };
    case 'tenPercentSales': return month('Profit added by 10% more sales');
    case 'onePercentPrice': return month('Profit added by 1% higher prices');
    default: return null;
  }
}
const line = (text: string, figures: StoryLine['figures'] = [], tone?: StoryLine['tone']): StoryLine => ({ text: tidy(text), figures: figures.map((f) => ({ ...f, ...(figureInfo(f.key) ?? {}) })), ...(tone ? { tone } : {}) });
const action = (text: string, impactPerYear: number | null, basis: string, page?: PageKey): StoryAction => ({ text: tidy(text), impactPerYear: impactPerYear != null && impactPerYear > 0 ? impactPerYear : null, basis: tidy(basis), ...(page ? { page } : {}) });
const byImpact = (a: StoryAction[]) => [...a].sort((p, q) => (q.impactPerYear ?? -1) - (p.impactPerYear ?? -1));
const fig = (key: string, b: Bundle) => ({ key, value: figureValue(key, b)! });

const AREA_PAGE: Record<string, PageKey> = { costs: 'costs', customers: 'customers', products: 'products', stock: 'products', cash: 'cash', debt: 'cash' };

function home(ix: BooksIndex, b: Bundle): PageStory {
  const o = b.owner, h = buildHome(ix, b);
  const lost = o.perMonth.profit < 0;
  const span = `In the last ${Math.round(o.months)} months`;
  const answer = lost
    ? line(`${span} you sold ${fmtInr(o.perMonth.sales)} a month and lost ${fmtInr(-o.perMonth.profit)} a month.`, [fig('salesPerMonth', b), fig('profitPerMonth', b)], 'bad')
    : line(`${span} you sold ${fmtInr(o.perMonth.sales)} a month and kept ${fmtInr(o.perMonth.profit)} a month as profit.`, [fig('salesPerMonth', b), fig('profitPerMonth', b)], 'good');
  const meaning = whatChanged(ix, b).slice(0, 3).map((c) => line(c.text, [], c.tone === 'up' ? 'good' : c.tone === 'down' ? 'warn' : undefined));
  const actions = h.attention.map((a) => action(a.action ? `${a.title}. ${a.action}` : a.title, a.impact, a.detail, AREA_PAGE[a.area] ?? 'costs'));
  return { key: 'home', question: QUESTIONS.home, answer, meaning, actions, caveats: h.caveats };
}

function costs(ix: BooksIndex, b: Bundle): PageStory {
  const o = b.owner, p = o.per100, h = buildHome(ix, b);
  const base = { key: 'costs' as const, question: QUESTIONS.costs, caveats: h.caveats };
  if (o.sales <= 0) return { ...base, answer: line('There are no sales in this period, so costs cannot be shown per ₹100 of sales.'), meaning: [], actions: [] };

  const costTotal = p.variable + p.fixed + p.tax;
  const loss = o.profit < 0;
  const pie: NonNullable<PageStory['pie']> = loss
    ? { title: 'How costs split', slices: ([['Costs that move with sales', p.variable, 'variable'], ['Costs that stay', p.fixed, 'fixed'], ['Tax', p.tax, 'tax']] as const).filter(([, v]) => v > 0).map(([label, v, kind]) => ({ label, value: v / costTotal * 100, kind })) }
    : { title: 'Each ₹100 of sales', slices: ([['Costs that move with sales', p.variable, 'variable'], ['Costs that stay', p.fixed, 'fixed'], ['Tax', p.tax, 'tax'], ['Profit', p.profit, 'profit']] as const).filter(([, v]) => v > 0).map(([label, v, kind]) => ({ label, value: v, kind })) };

  // round the parts so they add up to the rounded total (largest remainder), and name tax when there is some
  const parts = [p.variable, p.fixed, p.tax], total = Math.round(costTotal);
  const whole = parts.map(Math.floor);
  let spare = total - whole.reduce((t, x) => t + x, 0);
  [...parts.keys()].sort((x, y) => (parts[y] - whole[y]) - (parts[x] - whole[x])).forEach((i) => { if (spare > 0) { whole[i]++; spare--; } });
  const answer = loss
    ? line(`Costs are ₹${total} for every ₹100 of sales. ₹${whole[0]} moves with sales, ₹${whole[1]} stays the same${whole[2] > 0 ? ` and ₹${whole[2]} is tax` : ''}.`, [fig('costsPer100', b)], 'bad')
    : line(`Of every ₹100 of sales, ₹${Math.round(p.variable)} goes to costs that move with sales and ₹${Math.round(p.fixed)} to costs that stay the same. You keep ₹${Math.round(p.profit)}.`, [fig('variablePer100', b), fig('fixedPer100', b), fig('profitPer100', b)], p.profit >= 5 ? 'good' : 'warn');

  const meaning: StoryLine[] = [];
  const be = o.breakEven;
  if (be.salesPerMonth != null) {
    meaning.push(line(`You need about ${fmtInr(be.salesPerMonth)} of sales a month to cover all costs. Recent sales are ${fmtInr(o.perMonth.sales)} a month.`, [fig('breakEvenSales', b), fig('salesPerMonth', b)], be.marginOfSafety != null && be.marginOfSafety < 0 ? 'bad' : undefined));
    if (be.marginOfSafety != null) meaning.push(be.marginOfSafety >= 0
      ? line(`Sales could fall ${fmtPct(be.marginOfSafety, 0)} before you stop covering costs.`, [fig('marginOfSafety', b)], be.marginOfSafety < 0.1 ? 'warn' : 'good')
      : line(`Sales are ${fmtPct(-be.marginOfSafety, 0)} below that level.`, [fig('marginOfSafety', b)], 'bad'));
  } else meaning.push(line('Sales leave nothing after the costs that move with them, so there is no break-even level yet.', [], 'bad'));
  const topFixed = [...o.lines].filter((l) => l.fixed > 0).sort((x, y) => y.fixed - x.fixed)[0];
  const topVar = [...o.lines].filter((l) => l.variable > 0).sort((x, y) => y.variable - x.variable)[0];
  if (topFixed) meaning.push(line(`Your largest fixed cost is ${topFixed.ledger} at ${fmtInr(topFixed.fixed / o.months)} a month.`, [fig(`fixedLedger:${topFixed.ledger}`, b)]));
  if (topVar) meaning.push(line(`Your largest cost that moves with sales is ${topVar.ledger} at ${fmtInr(topVar.variable / o.months)} a month.`, [fig(`variableLedger:${topVar.ledger}`, b)]));
  if (p.otherIncome > 0) meaning.push(line(`Other income adds ₹${Math.round(p.otherIncome)} for every ₹100 of sales and is part of the profit shown.`, [fig('otherIncomePer100', b)]));

  const actions: StoryAction[] = [];
  for (const f of b.leakage) if (f.severity !== 'positive' && f.area !== 'data') actions.push(action(f.action ? `${f.title}. ${f.action}` : f.title, f.impact, f.detail, 'costs'));
  const cuttable = [...o.lines].filter((l) => l.fixed > 0 && !l.tags.some((t) => t === 'interest' || t === 'noncash' || t === 'oneoff' || t === 'tax')).sort((x, y) => y.fixed - x.fixed).slice(0, 3);
  for (const l of cuttable) actions.push(action(`Review ${l.ledger}, now ${fmtInr(l.fixed / o.months)} a month.`, (l.fixed / o.months) * 12 * 0.1, 'Yearly saving if this cost is cut by a tenth', 'costs'));
  return { ...base, answer, meaning, actions: byImpact(actions).slice(0, 6), pie };
}


const AGE_LABEL: Record<string, string> = { '0-90': 'Sold in the last 90 days', '91-180': 'Sold 91 to 180 days ago', '181-365': 'Sold 181 to 365 days ago', '365+': 'Sold over a year ago', 'no sale in period': 'No sale in the period' };

function customers(b: Bundle): PageStory {
  const c = b.customers, rows = c.rows;
  const base = { key: 'customers' as const, question: QUESTIONS.customers, caveats: c.note ? [tidy(c.note)] : [] };
  if (!rows.length || c.totalSales <= 0) return { ...base, answer: line('No customer sales were found in this period.'), meaning: [], actions: [] };
  const top = rows[0];
  const answer = line(`${top.name}, your biggest customer, is ${fmtPct(top.shareOfSales, 0)} of sales. Customers owe you ${fmtInr(c.totalOutstanding)}${c.totalOverdue > 0 ? `, and ${fmtInr(c.totalOverdue)} of that is past its credit period.` : '. None of it is past its credit period.'}`,
    [fig('topCustomerShare', b), fig('totalOutstanding', b), ...(c.totalOverdue > 0 ? [fig('totalOverdue', b)] : [])], c.concentration.top1 > 0.5 || (c.totalOutstanding > 0 && c.totalOverdue / c.totalOutstanding > 0.35) ? 'warn' : undefined);

  const first5 = rows.slice(0, 5);
  const rest = Math.max(0, 100 - first5.reduce((t, r) => t + r.shareOfSales * 100, 0));
  const slices: Slice[] = [...first5.map((r) => ({ label: r.name, value: r.shareOfSales * 100, kind: 'other' as const })), ...(rest > 0.05 ? [{ label: 'Everyone else', value: rest, kind: 'other' as const }] : [])];

  const meaning: StoryLine[] = [];
  meaning.push(line(`Your top 3 customers are ${fmtPct(c.concentration.top3, 0)} of sales.`, [fig('top3Share', b)], c.concentration.top3 > 0.7 ? 'warn' : undefined));
  const late = rows.filter((r) => r.avgDaysToPay != null && r.avgDaysToPay > r.creditPeriod + 5 && r.outstanding > 0).sort((x, y) => y.outstanding - x.outstanding).slice(0, 2);
  for (const r of late) meaning.push(line(`${r.name} takes ${Math.round(r.avgDaysToPay!)} days to pay against ${r.creditPeriod} allowed.`, [fig(`customerDays:${r.name}`, b)], 'warn'));
  const losing = rows.filter((r) => r.netContribution < 0).slice(0, 2);
  for (const r of losing) meaning.push(line(`After the cost of waiting for payment, ${r.name} loses you ${fmtInr(-r.netContribution)}.`, [fig(`customerLoss:${r.name}`, b)], 'bad'));

  const actions: StoryAction[] = [];
  for (const r of [...rows].filter((x) => x.overdue > 0).sort((x, y) => y.overdue - x.overdue).slice(0, 3)) {
    const tail = r.risk === 'high' ? `Hold further credit until it is cleared. An indicative limit is ${fmtInr(r.suggestedCreditLimit)}.` : 'Consider tighter payment terms.';
    actions.push({ text: tidy(`${r.name} is ${fmtInr(r.overdue)} past due. ${tail}`), impactPerYear: r.creditCost > 0 ? r.creditCost : null, basis: 'Yearly cost of the money tied up waiting for payment', page: 'customers' });
  }
  for (const f of c.findings) if ((f.id === 'cust-conc' || f.id === 'cust-overdue') && f.severity !== 'positive') actions.push(action(f.action ? `${f.title}. ${f.action}` : f.title, f.id === 'cust-conc' ? null : f.impact, f.detail, 'customers'));
  return { ...base, answer, meaning, actions: byImpact(actions), pie: { title: 'Share of sales', slices } };
}

function products(b: Bundle): PageStory {
  const pr = b.products, st = b.stock;
  const base = { key: 'products' as const, question: QUESTIONS.products, caveats: [] as string[] };
  if (!pr.available && !st.available) return { ...base, answer: line('Your books have no item quantities or stock items, so sales and stock cannot be shown by item.'), meaning: [], actions: [] };

  const meaning: StoryLine[] = [];
  const rated = pr.rows.filter((r) => r.marginPct != null && r.revenue > 0).sort((x, y) => y.marginPct! - x.marginPct!);
  let answer: StoryLine;
  if (pr.available && rated.length >= 2) {
    const best = rated[0], worst = rated[rated.length - 1];
    answer = line(`${best.item} earns your best margin at ${fmtPct(best.marginPct!, 0)}. ${worst.item} earns your lowest at ${fmtPct(worst.marginPct!, 0)}.`, [fig(`itemMargin:${best.item}`, b), fig(`itemMargin:${worst.item}`, b)]);
  } else if (pr.available && pr.rows.length) answer = line(`${pr.rows[0].item} is ${fmtPct(pr.rows[0].share, 0)} of item sales.`, [fig(`itemShare:${pr.rows[0].item}`, b)]);
  else answer = line(`Stock is worth ${fmtInr(st.totalValue)}, and ${fmtInr(st.deadValue)} of it has not sold in 180 days.`, [fig('stockValue', b), { key: 'deadValue', value: st.deadValue }]);
  if (pr.available) for (const r of pr.rows.filter((x) => x.priceTrend != null && Math.abs(x.priceTrend) >= 0.05).slice(0, 2)) meaning.push(line(`The average selling price of ${r.item} is ${r.priceTrend! > 0 ? 'up' : 'down'} ${Math.round(Math.abs(r.priceTrend!) * 100)}% over the period.`, [fig(`itemPrice:${r.item}`, b)]));

  const actions: StoryAction[] = [];
  let pie: PageStory['pie'];
  if (st.available) {
    meaning.push(line(`${fmtInr(st.deadValue)} of stock (${fmtPct(st.deadShare, 0)}) has not sold in 180 days.`, [fig('deadValue', b), fig('deadShare', b)], st.deadShare > 0.2 ? 'warn' : undefined));
    if (st.excessValue > 0) meaning.push(line(`${fmtInr(st.excessValue)} of stock is more than 90 days of cover on items that still sell.`, [fig('excessValue', b)]));
    const slices = (Object.entries(st.buckets) as [string, number][]).filter(([, v]) => v > 0).map(([k, v]) => ({ label: AGE_LABEL[k] ?? k, value: v, kind: 'other' as const }));
    if (slices.length) pie = { title: 'Stock by days since last sale', slices };
    if (st.notMovingValue > 0 && !st.findings.some((f) => f.severity !== 'positive')) actions.push(action(`Sell down or return stock that has not moved, worth ${fmtInr(st.notMovingValue)}.`, null, 'Cash released, not a yearly saving', 'products'));
  }
  for (const f of [...pr.findings, ...st.findings]) if (f.severity !== 'positive' && f.area !== 'data') actions.push(action(f.action ? `${f.title}. ${f.action}` : f.title, f.impact, f.detail, 'products'));
  return { ...base, answer, meaning, actions: byImpact(actions).slice(0, 6), ...(pie ? { pie } : {}) };
}

function cash(b: Bundle): PageStory {
  const c = b.cash13;
  const base = { key: 'cash' as const, question: QUESTIONS.cash };
  const caveats = c.assumptions.slice(0, 3).map(tidy);
  if (!c.weeks.length || b.owner.months < 3) return { ...base, answer: line('The 13-week cash outlook needs more history before it can be shown.'), meaning: [], actions: [], caveats };
  const short = c.firstShortfallWeek != null;
  const rises = c.minWeek === 0;                 // cash never dips below today's balance
  const answer = short
    ? line(`Cash runs short in week ${c.firstShortfallWeek}. It is lowest at ${fmtInr(c.minCash)} in week ${c.minWeek}.`, [fig('minCash', b), fig('minWeek', b)], 'bad')
    : rises
      ? line(`Cash stays at or above today's ${fmtInr(c.minCash)} for the next ${c.weeks.length} weeks.`, [fig('minCash', b)], 'good')
      : line(`Cash stays above ${fmtInr(c.minCash)} for the next ${c.weeks.length} weeks. The lowest point is in week ${c.minWeek}.`, [fig('minCash', b), fig('minWeek', b)], 'good');
  const meaning: StoryLine[] = [];
  if (c.conservative) meaning.push(line(`If customers pay slower, the lowest point falls to ${fmtInr(c.conservative.minCash)} in week ${c.conservative.minWeek}.`, [fig('conservativeMinCash', b)], c.conservative.minCash < 0 ? 'bad' : undefined));
  if (c.collectionsAtRisk > 0) meaning.push(line(`${fmtInr(c.collectionsAtRisk)} of expected collections may arrive late.`, [fig('collectionsAtRisk', b)], 'warn'));
  const dp = b.bank.drawingPower;
  if (dp.headroom != null) meaning.push(line(`Your bank limit leaves ${fmtInr(dp.headroom)} unused.`, [fig('headroom', b)]));
  if (b.loan.value != null) meaning.push(line(`Earnings cover loan payments ${b.loan.value.toFixed(1)} times.`, [fig('loanCover', b)], b.loan.value < 1.25 ? 'warn' : 'good'));

  const lowest = Math.min(c.minCash, c.conservative?.minCash ?? c.minCash);
  const actions: StoryAction[] = [];
  if (lowest < 0) actions.push(action(`Arrange about ${fmtInr(-lowest)} of funding before week ${c.firstShortfallWeek ?? (c.conservative && c.conservative.minCash < c.minCash ? (c.conservative.firstShortfallWeek ?? c.conservative.minWeek) : c.minWeek)}.`, null, 'Largest shortfall in the 13-week outlook', 'cash'));
  if (b.loan.value != null && b.loan.value < 1.25) actions.push(action('Loan cover is below the 1.25 times lenders usually want. Bring debt down or lift profit before borrowing more.', null, 'Earnings divided by interest and loan repayments', 'cash'));
  for (const f of c.findings) if (f.severity !== 'positive' && f.area !== 'data') actions.push(action(f.action ? `${f.title}. ${f.action}` : f.title, f.impact, f.detail, 'cash'));
  return { ...base, answer, meaning, actions: byImpact(actions).slice(0, 6), caveats, cash: { weeks: c.weeks.map((w) => ({ week: w.week, closing: w.closing })), minWeek: c.minWeek, minCash: c.minCash } };
}

function decisions(b: Bundle): PageStory {
  const o = b.owner, be = o.breakEven;
  const base = { key: 'decisions' as const, question: QUESTIONS.decisions, caveats: ['Tax is not modelled in what-if changes.'] };
  const answer = be.salesPerMonth != null
    ? line(`Sales need to reach ${fmtInr(be.salesPerMonth)} a month to cover all costs. Test a change below to see what it does to profit and cash.`, [fig('breakEvenSales', b)])
    : line('Sales leave nothing after the costs that move with them. Test a change below to see what it does to profit and cash.');
  const meaning = [
    line(`A 10% rise in sales adds about ${fmtInr(o.perMonth.contribution * 0.1)} a month before fixed costs change.`, [fig('tenPercentSales', b)]),
    line(`A 1% rise in prices, with the same sales, adds about ${fmtInr(o.perMonth.sales * 0.01)} a month.`, [fig('onePercentPrice', b)])
  ];
  const actions = be.sensitivity.slice(0, 3).map((x) => action(`Confirm whether ${x.ledger} (${fmtInr(Math.abs(x.amount))}) is fixed or moves with sales.${x.delta != null ? ` Break-even changes by ${fmtInr(Math.abs(x.delta))} a month if it is the other way.` : ''}`, null, 'Break-even if this cost were classed the other way', 'costs'));
  return { ...base, answer, meaning, actions };
}

export function explainTally(ix: BooksIndex, b: Bundle, _thr: Thresholds = DEFAULT_THRESHOLDS): Record<PageKey, PageStory> {
  return {
    home: home(ix, b), costs: costs(ix, b),
    customers: customers(b), products: products(b), cash: cash(b), decisions: decisions(b)
  };
}

/** Manual-entry companies have no ledgers, customers or items, so only home and what-if are explained. */
export function explainManual(m: ManualBundle): Partial<Record<PageKey, PageStory>> {
  const h = manualHome(m);
  if (!h || !m.report) return {};
  const g = h.glance, lost = g.profitPerMonth < 0;
  const f = [{ key: 'salesPerMonth', value: g.salesPerMonth }, { key: 'profitPerMonth', value: g.profitPerMonth }];
  const answer = lost
    ? line(`In ${h.periodLabel} you sold ${fmtInr(g.salesPerMonth)} a month and lost ${fmtInr(-g.profitPerMonth)} a month.`, f, 'bad')
    : line(`In ${h.periodLabel} you sold ${fmtInr(g.salesPerMonth)} a month and kept ${fmtInr(g.profitPerMonth)} a month as profit.`, f, 'good');
  const meaning = h.changed.map((c) => line(c.text, [], c.tone === 'up' ? 'good' : c.tone === 'down' ? 'warn' : undefined));
  if (g.breakEvenSales != null) meaning.push(line(`You need about ${fmtInr(g.breakEvenSales)} of sales a month to cover all costs.`, [{ key: 'breakEvenSales', value: g.breakEvenSales }]));
  const actions = h.attention.map((a) => action(a.action ? `${a.title}. ${a.action}` : a.title, a.impact, a.detail, a.area === 'costs' ? 'decisions' : undefined));
  const caveats = [tidy(m.note)];
  const decisions: PageStory = {
    key: 'decisions', question: QUESTIONS.decisions, caveats: ['Tax is not modelled in what-if changes.'], actions: [],
    answer: g.breakEvenSales != null ? line(`Sales need to reach ${fmtInr(g.breakEvenSales)} a month to cover all costs. Test a change below to see what it does to profit.`, [{ key: 'breakEvenSales', value: g.breakEvenSales }]) : line('Test a change below to see what it does to profit.'),
    meaning: [line(`A 1% rise in prices, with the same sales, adds about ${fmtInr(g.salesPerMonth * 0.01)} a month.`, [{ key: 'onePercentPrice', value: g.salesPerMonth * 0.01 }])]
  };
  return { home: { key: 'home', question: QUESTIONS.home, answer, meaning, actions, caveats }, decisions };
}
