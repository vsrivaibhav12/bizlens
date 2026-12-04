import { describe, expect, it } from 'vitest';
import { BooksIndex, analyseTally, classifyCosts, computeOwner, computePL, monthlyOwner } from '../src/index.ts';
import { makeBooks } from './fixtures.ts';

const books = makeBooks();
const ix = new BooksIndex(books);
const cls = classifyCosts(ix, books.from, books.to);
const owner = computeOwner(ix, cls, books.from, books.to);
const pl = computePL(ix, books.from, books.to);

describe('owner model', () => {
  it('sales − variable = contribution; contribution − fixed + other income = profit before tax', () => {
    expect(owner.contribution).toBeCloseTo(owner.sales - owner.variable, 2);
    expect(owner.profitBeforeTax).toBeCloseTo(owner.contribution - owner.fixed + owner.otherIncome, 2);
    expect(owner.profit).toBeCloseTo(owner.profitBeforeTax - owner.tax, 2);
  });
  it('variable + fixed + tax + ignored reconcile to total expense ledgers plus the stock movement, to the rupee', () => {
    const expenses = pl.purchases + pl.directExpenses + pl.indirectExpenses;
    expect(owner.variable + owner.fixed + owner.tax + owner.ignored).toBeCloseTo(expenses + owner.stockAdjustment, 0);
    expect(owner.totalCosts).toBeCloseTo(owner.variable + owner.fixed, 6);
  });
  it('ties back to statement net profit (ignored items added back)', () => {
    expect(Math.abs(owner.reconciliation.difference)).toBeLessThan(1);
    expect(owner.profit - owner.ignored).toBeCloseTo(pl.netProfit, 0);
  });
  it('keeps interest and depreciation inside fixed costs as tags', () => {
    const int = owner.lines.find((l) => /interest/i.test(l.ledger))!;
    const dep = owner.lines.find((l) => /deprec/i.test(l.ledger))!;
    expect(int.bucket).toBe('fixed'); expect(int.tags).toContain('interest');
    expect(dep.bucket).toBe('fixed'); expect(dep.tags).toContain('noncash');
    expect(owner.fixed).toBeGreaterThan(int.amount + dep.amount);
    expect(owner.interest).toBeCloseTo(int.amount, 2);
    expect(owner.cashProfit).toBeCloseTo(owner.profit + owner.nonCash, 2);
    expect(owner.profitBeforeInterest).toBeCloseTo(owner.profitBeforeTax + owner.interest, 2);
  });
  it('cash break-even is lower than break-even when non-cash costs exist', () => {
    expect(owner.breakEven.cashSalesPerMonth!).toBeLessThan(owner.breakEven.salesPerMonth!);
    expect(owner.breakEven.salesPerMonth!).toBeCloseTo(owner.perMonth.fixed / owner.contributionMargin, 2);
  });
  it('per-₹100 view adds up to 100 plus other income', () => {
    const p = owner.per100;
    expect(p.variable + p.fixed + p.tax + p.profit).toBeCloseTo(100 + p.otherIncome, 6);
  });
  it('tax ledgers are tagged and kept out of both buckets', () => {
    const b2 = makeBooks();
    b2.ledgers.push({ name: 'Provision for Income Tax', parent: 'Indirect Expenses', opening: 0 });
    const alt = b2.vouchers.find((v) => v.baseType === 'sales')!;
    b2.vouchers.push({ ...alt, id: 'TAX1', baseType: 'journal', type: 'Journal', party: null, inventory: [], entries: [{ ledger: 'Provision for Income Tax', amount: 50000 }, { ledger: 'GST Payable', amount: -50000 }] });
    const ix2 = new BooksIndex(b2);
    const c2 = classifyCosts(ix2, b2.from, b2.to);
    const o2 = computeOwner(ix2, c2, b2.from, b2.to);
    expect(c2.find((c) => c.ledger === 'Provision for Income Tax')!.tags).toContain('tax');
    expect(o2.tax).toBeCloseTo(50000, 0);
    expect(o2.profitBeforeTax).toBeCloseTo(owner.profitBeforeTax, 0);
    expect(o2.profit).toBeCloseTo(owner.profit - 50000, 0);
  });
  it('an ignored ledger is excluded from both buckets', () => {
    const rent = cls.find((c) => c.ledger === 'Rent')!;
    const o2 = computeOwner(ix, classifyCosts(ix, books.from, books.to, [{ ledger: 'Rent', cls: 'fixed', tags: ['ignore'] }]), books.from, books.to);
    expect(o2.fixed).toBeCloseTo(owner.fixed - ix.movement('Rent', books.from, books.to), 0);
    expect(o2.ignored).toBeCloseTo(ix.movement('Rent', books.from, books.to), 0);
    expect(rent.bucket).toBe('fixed');
  });
});

describe('monthly owner series', () => {
  const mo = monthlyOwner(ix, cls, books.from, books.to);
  it('adds up to the period totals, including the estimated stock movement', () => {
    const s = (a: number[]) => a.reduce((t, x) => t + x, 0);
    expect(s(mo.sales)).toBeCloseTo(owner.sales, 0);
    expect(s(mo.variable)).toBeCloseTo(owner.variable, 0);
    expect(s(mo.fixed)).toBeCloseTo(owner.fixed, 0);
    expect(s(mo.profit)).toBeCloseTo(owner.profitBeforeTax, 0);
    expect(mo.stockEstimated).toBe(true);
  });
});

describe('bundle', () => {
  const { bundle } = analyseTally(books);
  it('exposes owner model, loan cover and a runway that states its assumption', () => {
    expect(bundle.owner.profit).toBeCloseTo(owner.profit, 2);
    expect(bundle.loan.principalSource).toBe('inferred');
    const o = analyseTally(books, { owner: { principalPerMonth: 20000 } }).bundle;
    expect(o.loan.principalSource).toBe('owner');
    expect(o.loan.obligations).toBeCloseTo(o.owner.interest + 20000 * o.months, 0);
    expect(o.runway.basis).toMatch(/sales stopped/i);
  });
});

describe('stock and forecast honesty', () => {
  const b = analyseTally(books).bundle;
  it('classifies stock by sales rate and never calls it old', () => {
    expect(b.stock.note).toMatch(/never called/);
    for (const r of b.stock.rows) expect(['moving', 'slow', 'not-moving']).toContain(r.status);
    expect(b.stock.excessValue).toBeGreaterThanOrEqual(0);
  });
  it('13-week plan has a conservative case no better than base and states how odds were set', () => {
    expect(b.cash13.conservative!.minCash).toBeLessThanOrEqual(b.cash13.minCash + 1);
    expect(b.cash13.collectionBasis.curve).toHaveLength(5);
    expect(b.cash13.assumptions.join(' ')).toMatch(/collection odds|too little history/i);
    const o = analyseCliCapex();
    expect(o).toBeLessThan(b.cash13.minCash);
  });
});
import { cashForecast13 } from '../src/index.ts';
function analyseCliCapex() {
  const ix2 = new BooksIndex(books);
  return cashForecast13(ix2, books.from, books.to, [], { plannedCapex: [{ week: 2, amount: 5_000_000 }] }).minCash;
}

import { baseFromOwner, project, simulate, stressTest } from '../src/index.ts';
describe('simulator uses the owner model', () => {
  const { bundle: bd } = analyseTally(books);
  const base = baseFromOwner(bd.report, bd.owner);
  it('baseline month matches the owner model profit', () => {
    const p = project(base, [], 12);
    const monthly = p.profit.reduce((t, x) => t + x, 0) / 12;
    expect(Math.abs(monthly - bd.owner.perMonth.profit)).toBeLessThan(Math.abs(bd.owner.perMonth.profit) * 0.01 + 50);
  });
  it('supplier cost, mix, stock and repay decisions flow through profit and cash', () => {
    const b = project(base, [], 12);
    expect(simulate(base, [{ type: 'supplierCost', pct: 10, startMonth: 1 }]).summary.profit12.delta).toBeLessThan(0);
    expect(simulate(base, [{ type: 'mix', marginPts: 3, startMonth: 1 }]).summary.profit12.delta).toBeGreaterThan(0);
    expect(simulate(base, [{ type: 'stockCut', amount: 100000, months: 3, startMonth: 1 }]).summary.cashEnd.delta).toBeGreaterThan(50000);
    const r = project(base, [{ type: 'repay', amount: 100000, startMonth: 2 }], 12);
    expect(r.debt[11]).toBeLessThan(b.debt[11]);
    expect(r.cash[11]).toBeLessThan(b.cash[11]);
  });
  it('stress test applies the same decisions as the main projection', () => {
    const hist = { sales: bd.ownerMonthly.sales };
    const plain = stressTest(base, hist, { runs: 400, decisions: [] });
    const cut = stressTest(base, hist, { runs: 400, decisions: [{ type: 'supplierCost', pct: 25, startMonth: 1 }, { type: 'repay', amount: 50000, startMonth: 1 }] });
    expect(cut.profit.p50).toBeLessThan(plain.profit.p50);
  });
});

import { toLegacyCls } from '../src/index.ts';
describe('pre-UI invariants', () => {
  const { bundle: bd } = analyseTally(books);
  it('saving an owner-model treatment keeps the cash bridge reconciled', () => {
    const ov = [{ ledger: 'Depreciation', cls: toLegacyCls('fixed', 0, ['noncash']), tags: ['noncash' as const] }, { ledger: 'Interest on Term Loan', cls: toLegacyCls('fixed', 0, ['interest']), tags: ['interest' as const] }];
    expect(ov[0].cls).toBe('depreciation');
    const o = analyseTally(books, { overrides: ov }).bundle;
    expect(Math.abs(o.bridge.residual)).toBeLessThan(1);
    expect(Math.abs(bd.bridge.residual)).toBeLessThan(1);
  });
  it('customer sales plus unattributed sales equal business sales', () => {
    expect(bd.customers.rows.reduce((t, r) => t + r.sales, 0) + bd.customers.unattributedSales).toBeCloseTo(bd.pl.revenue, 0);
  });
  it('flags partial months and only reports a day-of-month when break-even is reachable', () => {
    const b2 = makeBooks({ months: 12 });
    const ixp = new BooksIndex(b2);
    const c = classifyCosts(ixp, b2.from, '2026-03-15');
    const mo = monthlyOwner(ixp, c, b2.from, '2026-03-15');
    expect(mo.complete[mo.complete.length - 1]).toBe(false);
    expect(mo.complete[0]).toBe(true);
    const o = computeOwner(ixp, c, b2.from, b2.to);
    if (o.breakEven.salesPerMonth! > o.breakEven.avgSalesPerMonth) expect(o.breakEven.dayReached).toBeNull();
  });
  it('keeps estimated monthly stock movement sane when stock runs out or goes oversold (no −₹77 L month)', () => {
    const b2 = makeBooks({ months: 24, seed: 11 });
    const ix2 = new BooksIndex(b2);
    const mo = monthlyOwner(ix2, classifyCosts(ix2, b2.from, b2.to), b2.from, b2.to);
    const sorted = [...mo.variable].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)];
    for (const v of mo.variable) { expect(v).toBeGreaterThan(0); expect(v).toBeLessThan(median * 3); }
    expect(mo.variable.reduce((t, x) => t + x, 0)).toBeCloseTo(computeOwner(ix2, classifyCosts(ix2, b2.from, b2.to), b2.from, b2.to).variable, -1);
  });
});
