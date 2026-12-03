import { describe, expect, it } from 'vitest';
import { analyseTally, baseFromOwner, buildHome, goalProgress, GOAL_TYPES, whatChanged } from '../src/index.ts';
import { makeBooks } from './fixtures.ts';

const books = makeBooks({ months: 14 });
const { ix, bundle } = analyseTally(books);
const home = buildHome(ix, bundle);

describe('home', () => {
  it('shows owner-model numbers that match the model exactly', () => {
    expect(home.glance.salesPerMonth).toBeCloseTo(bundle.owner.perMonth.sales, 6);
    expect(home.glance.profitPerMonth).toBeCloseTo(bundle.owner.perMonth.profit, 6);
    expect(home.glance.breakEvenSales).toBeCloseTo(bundle.owner.breakEven.salesPerMonth!, 6);
  });
  it('the ₹100 view adds up', () => {
    const v = home.per100.filter((p) => p.kind !== 'other').reduce((t, p) => t + p.value, 0);
    expect(v).toBeCloseTo(100 + bundle.owner.per100.otherIncome, 6);
  });
  it('lists at most three attention items, one per area, none positive', () => {
    expect(home.attention.length).toBeLessThanOrEqual(3);
    expect(new Set(home.attention.map((a) => a.area)).size).toBe(home.attention.length);
    expect(home.attention.every((a) => a.severity !== 'positive')).toBe(true);
  });
  it('compares only complete months and explains without claiming a cause', () => {
    const ch = whatChanged(ix, bundle);
    expect(ch.length).toBeGreaterThan(0);
    expect(ch.map((c) => c.text).join(' ')).not.toMatch(/because|due to|caused/i);
    const partial = analyseTally(books, { to: '2026-05-15' });
    const om = partial.bundle.ownerMonthly;
    expect(om.complete[om.complete.length - 1]).toBe(false);
  });
  it('gives a conservative funding view and its assumptions', () => {
    expect(home.outlook.assumptions.length).toBeGreaterThan(1);
    expect(home.outlook.fundingGap).toBeGreaterThanOrEqual(0);
    if (home.outlook.expectedProfit) expect(home.outlook.expectedProfit.low).toBeLessThanOrEqual(home.outlook.expectedProfit.high);
  });
});

describe('goals', () => {
  const today = books.to;
  it('measures progress and gives a rule-based reason for the remaining gap', () => {
    const cur = bundle.owner.perMonth.profit;
    const p = goalProgress({ type: 'profit', baseline: cur, target: cur + 100000, startedOn: books.from, dueBy: null }, bundle, today);
    expect(p.progress).toBe(0);
    expect(p.gap).toBeCloseTo(100000, 0);
    expect(p.gapReason).toMatch(/contribution margin/);
    const done = goalProgress({ type: 'profit', baseline: cur - 100000, target: cur - 1, startedOn: books.from }, bundle, today);
    expect(done.status).toBe('reached');
  });
  it('attaches the effect of a chosen plan from the same model', () => {
    const cur = bundle.owner.perMonth.profit;
    const base = baseFromOwner(bundle.report, bundle.owner);
    const p = goalProgress({ type: 'profit', baseline: cur, target: cur + 50000, startedOn: books.from, plan: [{ type: 'mix', marginPts: 3, startMonth: 1 }] }, bundle, today, base);
    expect(p.expected!.perMonth).toBeGreaterThan(0);
  });
  it('every goal type resolves to a number on a Tally company', () => {
    for (const t of GOAL_TYPES) {
      const p = goalProgress({ type: t.type, baseline: 0, target: 1, startedOn: books.from }, bundle, today);
      expect(p.current).not.toBeUndefined();
    }
  });
  it('flags a goal as behind when time has run ahead of progress', () => {
    const cur = bundle.owner.perMonth.profit;
    const p = goalProgress({ type: 'profit', baseline: cur, target: cur + 1e6, startedOn: '2026-01-01', dueBy: '2026-03-01' }, bundle, '2026-02-25');
    expect(p.status).toBe('behind');
  });
});
