import type { Bundle } from './analyse.ts';
import type { BooksIndex } from './books.ts';
import { DEFAULT_THRESHOLDS, type Thresholds } from './classic.ts';
import { buildHome, whatChanged } from './home.ts';
import { fmtInr, fmtPct } from './util.ts';

/**
 * Plain-language explanations for each owner page. Rule-based and deterministic: every sentence is built from bundle
 * values, lists the figures it quotes (so tests can check them), and describes what moved, never why.
 */
export type PageKey = 'home' | 'costs' | 'customers' | 'products' | 'cash' | 'decisions';
export interface StoryLine { text: string; figures: { key: string; value: number }[]; tone?: 'good' | 'warn' | 'bad' }
export interface StoryAction { text: string; impactPerYear: number | null; page?: PageKey; basis: string }
export interface Slice { label: string; value: number; kind: 'variable' | 'fixed' | 'tax' | 'profit' | 'other' }
export interface PageStory {
  key: PageKey; question: string; answer: StoryLine; meaning: StoryLine[]; actions: StoryAction[]; caveats: string[];
  /** page-specific chart data; absent means no chart */
  pie?: { title: string; slices: Slice[] };
}

export const QUESTIONS: Record<PageKey, string> = {
  home: 'How am I doing?', costs: 'Where does money go?', customers: 'Who pays me?',
  products: 'What sells?', cash: 'Will cash run short?', decisions: 'What if I…?'
};

/** Tests and callers resolve a quoted figure back to its bundle value. Ledger figures are rupees a month. */
export function figureValue(key: string, b: Bundle): number | null {
  const o = b.owner;
  const [head, arg] = [key.split(':')[0], key.slice(key.indexOf(':') + 1)];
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
    default: return null;
  }
}

/** The house style: no em dashes in anything an owner reads. */
const tidy = (s: string) => s.replace(/\s+—\s+/g, ', ').replace(/—/g, '-');
const line = (text: string, figures: StoryLine['figures'] = [], tone?: StoryLine['tone']): StoryLine => ({ text: tidy(text), figures, ...(tone ? { tone } : {}) });
const action = (text: string, impactPerYear: number | null, basis: string, page?: PageKey): StoryAction => ({ text: tidy(text), impactPerYear: impactPerYear != null && impactPerYear > 0 ? impactPerYear : null, basis: tidy(basis), ...(page ? { page } : {}) });
const byImpact = (a: StoryAction[]) => [...a].sort((p, q) => (q.impactPerYear ?? -1) - (p.impactPerYear ?? -1));
const fig = (key: string, b: Bundle) => ({ key, value: figureValue(key, b)! });

const AREA_PAGE: Record<string, PageKey> = { costs: 'costs', customers: 'customers', products: 'products', stock: 'products', cash: 'cash', debt: 'cash' };

function placeholder(key: PageKey): PageStory {
  return { key, question: QUESTIONS[key], answer: line('Not ready.'), meaning: [], actions: [], caveats: [] };
}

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

  const answer = loss
    ? line(`Costs are ₹${Math.round(costTotal)} for every ₹100 of sales. ₹${Math.round(p.variable)} moves with sales and ₹${Math.round(p.fixed)} stays the same.`, [fig('costsPer100', b), fig('variablePer100', b), fig('fixedPer100', b)], 'bad')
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
  for (const l of cuttable) actions.push(action(`Review ${l.ledger}, now ${fmtInr(l.fixed / o.months)} a month.`, (l.fixed / o.months) * 12 * 0.1, 'Saving if this cost is cut by a tenth', 'costs'));
  return { ...base, answer, meaning, actions: byImpact(actions).slice(0, 6), pie };
}

export function explainTally(ix: BooksIndex, b: Bundle, _thr: Thresholds = DEFAULT_THRESHOLDS): Record<PageKey, PageStory> {
  return {
    home: home(ix, b), costs: costs(ix, b),
    customers: placeholder('customers'), products: placeholder('products'), cash: placeholder('cash'), decisions: placeholder('decisions')
  };
}
