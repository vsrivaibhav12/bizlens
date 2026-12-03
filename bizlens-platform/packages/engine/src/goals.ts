import type { Bundle } from './analyse.ts';
import { simulate, type Decision, type SimBase } from './simulate.ts';
import { daysBetween, fmtInr, round } from './util.ts';

export type GoalType = 'profit' | 'cash' | 'fixed' | 'stock' | 'breakeven' | 'debt' | 'customer_mix' | 'product_mix';
export const GOAL_TYPES: { type: GoalType; label: string; unit: 'rupees' | 'percent'; direction: 'up' | 'down'; hint: string }[] = [
  { type: 'profit', label: 'Increase monthly profit', unit: 'rupees', direction: 'up', hint: 'Profit per month, after tax' },
  { type: 'cash', label: 'Reach a target cash balance', unit: 'rupees', direction: 'up', hint: 'Cash and bank today' },
  { type: 'fixed', label: 'Reduce fixed costs', unit: 'rupees', direction: 'down', hint: 'Fixed costs per month' },
  { type: 'stock', label: 'Reduce stock', unit: 'rupees', direction: 'down', hint: 'Value of stock held' },
  { type: 'breakeven', label: 'Lower the sales needed to cover costs', unit: 'rupees', direction: 'down', hint: 'Break-even sales per month' },
  { type: 'debt', label: 'Reduce debt', unit: 'rupees', direction: 'down', hint: 'Total borrowings' },
  { type: 'customer_mix', label: 'Depend less on one customer', unit: 'percent', direction: 'down', hint: 'Share of sales from your biggest customer' },
  { type: 'product_mix', label: 'Improve margin through product mix', unit: 'percent', direction: 'up', hint: 'Contribution margin (share of each sale left after variable costs)' }
];

export interface GoalDef { type: GoalType; target: number; baseline: number; startedOn: string; dueBy?: string | null; plan?: Decision[] | null; note?: string | null }

export function currentValue(type: GoalType, b: Bundle): number | null {
  const o = b.owner;
  switch (type) {
    case 'profit': return o.perMonth.profit;
    case 'cash': return b.runway.cash;
    case 'fixed': return o.perMonth.fixed;
    case 'stock': return b.stock.available ? b.stock.totalValue : b.pl.closingStock;
    case 'breakeven': return o.breakEven.salesPerMonth;
    case 'debt': return b.report.bs.totalDebt;
    case 'customer_mix': return b.customers.rows.length ? b.customers.rows[0].shareOfSales * 100 : null;
    case 'product_mix': return o.contributionMargin * 100;
  }
}

export interface GoalProgress {
  current: number | null; start: number; target: number; progress: number;
  status: 'reached' | 'on-track' | 'behind' | 'in-progress' | 'no-data';
  expected: { perMonth: number; text: string } | null;
  gap: number | null; gapReason: string; review: { on: string; text: string };
}

/** Transparent arithmetic only: how far from start to target, and a rule-based reason for any gap. */
export function goalProgress(g: GoalDef, b: Bundle, today: string, base?: SimBase): GoalProgress {
  const meta = GOAL_TYPES.find((t) => t.type === g.type)!;
  const cur = currentValue(g.type, b);
  const span = g.target - g.baseline;
  const raw = cur == null || span === 0 ? 0 : (cur - g.baseline) / span;
  const progress = Math.max(0, Math.min(1, raw));
  const reached = cur != null && (meta.direction === 'up' ? cur >= g.target : cur <= g.target);
  const gap = cur == null ? null : meta.direction === 'up' ? Math.max(0, g.target - cur) : Math.max(0, cur - g.target);
  let status: GoalProgress['status'] = cur == null ? 'no-data' : reached ? 'reached' : 'in-progress';
  if (!reached && cur != null && g.dueBy && g.dueBy > g.startedOn) {
    const elapsed = Math.max(0, Math.min(1, daysBetween(g.startedOn, today) / daysBetween(g.startedOn, g.dueBy)));
    status = progress >= elapsed - 0.1 ? 'on-track' : 'behind';
  }
  const fmt = (v: number) => (meta.unit === 'percent' ? `${round(v, 1)}%` : fmtInr(v));
  const o = b.owner;
  let reason = '';
  if (reached) reason = 'Target reached.';
  else if (gap != null) {
    const cm = o.contributionMargin;
    switch (g.type) {
      case 'profit': reason = cm > 0 ? `${fmtInr(gap)} a month short. At your ${Math.round(cm * 100)}% contribution margin that needs about ${fmtInr(gap / cm)} more sales a month, or ${fmtInr(gap)} less fixed cost.` : `${fmtInr(gap)} a month short; sales currently leave nothing after variable costs.`; break;
      case 'cash': reason = `${fmtInr(gap)} short. Cash profit is ${fmtInr(o.perMonth.profit + o.nonCash / o.months)} a month, so at that rate it takes about ${o.perMonth.profit > 0 ? Math.ceil(gap / (o.perMonth.profit + o.nonCash / o.months)) : 'many'} months before working capital and loan repayments.`; break;
      case 'fixed': reason = `${fmtInr(gap)} a month above target. Your biggest fixed costs are ${o.lines.filter((l) => l.fixed > 0).sort((a, c) => c.fixed - a.fixed).slice(0, 2).map((l) => l.ledger).join(' and ') || 'not yet identified'}.`; break;
      case 'stock': reason = `${fmtInr(gap)} above target. About ${fmtInr(b.stock.excessValue)} is beyond 90 days of cover and ${fmtInr(b.stock.notMovingValue)} has not moved in 6 months.`; break;
      case 'breakeven': reason = `${fmtInr(gap)} a month above target. Break-even falls when fixed costs fall or the contribution margin rises.`; break;
      case 'debt': reason = `${fmtInr(gap)} above target. Loan repayments run at about ${fmtInr(b.loan.principalPerMonth)} a month.`; break;
      case 'customer_mix': reason = `${b.customers.rows[0]?.name ?? 'The biggest customer'} is ${fmt(cur!)} of sales; the target is ${fmt(g.target)}. It falls as other customers grow or this one shrinks.`; break;
      case 'product_mix': reason = `Contribution margin is ${fmt(cur!)}, ${fmt(gap)} below target. Look at product contribution and supplier rates.`; break;
    }
  }
  let expected: GoalProgress['expected'] = null;
  if (g.plan?.length && base && (g.type === 'profit' || g.type === 'cash')) {
    const s = simulate(base, g.plan, 12);
    const perMonth = g.type === 'profit' ? s.summary.profit12.delta / 12 : s.summary.cashEnd.delta;
    expected = { perMonth, text: g.type === 'profit' ? `The chosen plan adds about ${fmtInr(perMonth)} of profit a month.` : `The chosen plan changes cash by ${fmtInr(perMonth)} over 12 months.` };
  }
  return { current: cur, start: g.baseline, target: g.target, progress, status, expected, gap, gapReason: reason, review: { on: today, text: cur == null ? 'No data yet.' : `${fmt(cur)} now, from ${fmt(g.baseline)} at the start; target ${fmt(g.target)}.` } };
}
