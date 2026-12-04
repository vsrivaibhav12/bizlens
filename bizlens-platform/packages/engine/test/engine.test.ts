import { describe, expect, it } from 'vitest';
import { makeBooks } from './fixtures.ts';
import { analyseTally, BooksIndex, classifyCosts, computeBS, computePL, forecastSeries, planGoal, project, reconcile, simulate, stressTest, baseFromReport, benchmark, evaluateAlerts, traceLedger, priceVolumeMix, cashBridge, type Metrics } from '../src/index.ts';

const books = makeBooks();
const { ix, bundle } = analyseTally(books);

describe('foundation', () => {
  it('maps Tally groups to account kinds through the parent chain', () => {
    expect(ix.kindOf('HDFC Bank')).toBe('bank');
    expect(ix.kindOf('Alpha Traders')).toBe('debtors');
    expect(ix.kindOf('Term Loan - HDFC')).toBe('loan_secured');
    expect(ix.kindOf('Rent')).toBe('indirect_exp');
  });

  it('balance sheet balances (assets = liabilities + equity)', () => {
    expect(Math.abs(bundle.bs.imbalance)).toBeLessThan(1);
    expect(bundle.bs.totalAssets).toBeGreaterThan(0);
  });

  it('P&L adds up and includes the stock movement', () => {
    const pl = computePL(ix, books.from, books.to);
    expect(pl.closingStock - pl.openingStock).toBe(50000);
    expect(pl.netProfit).toBeCloseTo(pl.grossProfit + pl.indirectIncome - pl.indirectExpenses, 2);
  });

  it('reconciles to the balances Tally reports and detects a tampered one', () => {
    expect(reconcile(ix).status).toBe('verified');
    const b2 = makeBooks();
    b2.ledgers.find((l) => l.name === 'HDFC Bank')!.reportedClosing! += 5000;
    const rec = reconcile(new BooksIndex(b2));
    expect(rec.status).toBe('differences');
    expect(rec.mismatches[0].ledger).toBe('HDFC Bank');
    expect(Math.round(rec.mismatches[0].diff)).toBe(-5000);
  });
});

describe('cost classification', () => {
  const cls = new Map(bundle.classification.map((c) => [c.ledger, c]));
  it('finds fixed, variable, interest and depreciation', () => {
    expect(cls.get('Rent')!.cls).toBe('fixed');
    expect(cls.get('Salary')!.cls).toBe('fixed');
    expect(cls.get('Freight Outward')!.cls).toBe('variable');
    expect(cls.get('Sales Commission')!.cls).toBe('variable');
    expect(cls.get('Purchases - Goods')!.cls).toBe('variable');
    expect(cls.get('Interest on Term Loan')!.cls).toBe('interest');
    expect(cls.get('Depreciation')!.cls).toBe('depreciation');
  });
  it('manual overrides win and are marked confirmed', () => {
    const c = classifyCosts(ix, books.from, books.to, [{ ledger: 'Rent', cls: 'variable' }]).find((x) => x.ledger === 'Rent')!;
    expect(c.cls).toBe('variable'); expect(c.source).toBe('manual'); expect(c.confidence).toBe(1);
  });
});

describe('cash bridge', () => {
  it('explains the whole movement in cash', () => {
    const b = cashBridge(ix, books.from, books.to);
    expect(Math.abs(b.residual)).toBeLessThan(1);
    const sumSteps = b.steps.filter((s) => s.kind !== 'start' && s.kind !== 'end').reduce((t, s) => t + s.amount, 0);
    expect(b.openingCash + sumSteps).toBeCloseTo(b.closingCash, 0);
  });
});

describe('customers', () => {
  const rows = new Map(bundle.customers.rows.map((r) => [r.name, r]));
  it('computes days to pay from receipts', () => {
    expect(rows.get('Alpha Traders')!.avgDaysToPay!).toBeGreaterThan(25);
    expect(rows.get('Alpha Traders')!.avgDaysToPay!).toBeLessThan(40);
  });
  it('spots the customer who keeps paying slower', () => {
    const d = rows.get('Delta Retail')!;
    expect(d.avgDaysToPay!).toBeGreaterThan(rows.get('Alpha Traders')!.avgDaysToPay!);
    expect(d.trendDays ?? 0).toBeGreaterThan(5);
    expect(d.risk).not.toBe('low');
  });
  it('shares add to 100% and top customer is Alpha', () => {
    expect(bundle.customers.rows[0].name).toBe('Alpha Traders');
    expect(bundle.customers.rows.reduce((t, r) => t + r.shareOfSales, 0)).toBeCloseTo(1, 5);
  });
});

describe('products and price-volume-mix', () => {
  it('computes item margin from purchase cost', () => {
    const w = bundle.products.rows.find((r) => r.item === 'Widget')!;
    expect(w.marginPct!).toBeGreaterThan(0.3);
    expect(w.avgPrice).toBeGreaterThan(w.avgCost!);
  });
  it('splits a revenue change into price and volume that add up', () => {
    const p = priceVolumeMix(ix, { from: '2025-04-01', to: '2025-09-30' }, { from: '2025-10-01', to: '2026-03-31' });
    expect(p.available).toBe(true);
    expect(p.price + p.volume + (p.mix ?? 0) + p.newItems + p.lostItems).toBeCloseTo(p.delta, 0);
  });
});

describe('leakage', () => {
  it('finds supplier rate creep, the duplicate bill and the odd journal', () => {
    const ids = bundle.leakage.map((f) => f.id);
    expect(ids.some((i) => i.startsWith('leak-rate-Supplier One'))).toBe(true);
    expect(ids).toContain('leak-duplicates');
    expect(ids).toContain('leak-journals');
  });
});

describe('stock', () => {
  it('flags the item that never sold as dead stock', () => {
    expect(bundle.stock.available).toBe(true);
    expect(bundle.stock.rows.find((r) => r.item === 'Gadget')!.bucket).toBe('no sale in period');
    expect(bundle.stock.deadValue).toBe(80000);
  });
});

describe('bank readiness', () => {
  it('builds drawing power and DSCR', () => {
    expect(bundle.bank.drawingPower.total).toBeGreaterThan(0);
    expect(bundle.bank.dscr.value).not.toBeNull();
    expect(bundle.bank.loans[0].repaidInPeriod).toBe(240000);
  });
});

describe('forecasts', () => {
  it('13-week cash forecast is self-consistent', () => {
    const c = bundle.cash13;
    expect(c.weeks).toHaveLength(13);
    let cash = c.openingCash;
    for (const w of c.weeks) { cash += w.net; expect(w.closing).toBeCloseTo(cash, 3); }
    expect(c.minCash).toBeLessThanOrEqual(c.openingCash + 1e-6);
  });
  it('uses owner-declared principal and committed payments in the 13-week forecast', () => {
    const base = analyseTally(books, { owner: {} }).bundle.cash13;
    const withOwner = analyseTally(books, { owner: { principalPerMonth: 10_000_000, committedPerMonth: 10_000_000 } }).bundle.cash13;
    expect(withOwner.minCash).toBeLessThan(base.minCash);
    const debtOut = withOwner.weeks.reduce((s, w) => s + w.outDebt, 0);
    const otherOut = withOwner.weeks.reduce((s, w) => s + w.outOther, 0);
    expect(debtOut).toBeGreaterThan(0);
    expect(otherOut).toBeGreaterThan(0);
  });
  it('series forecast stays within its bands and uses seasonality only with 24+ months', () => {
    const f = forecastSeries(Array.from({ length: 30 }, (_, i) => 100 + i + 20 * Math.sin((i / 12) * 2 * Math.PI)), 6);
    expect(f.method).toContain('seasonal');
    f.point.forEach((p, i) => { expect(f.low[i]).toBeLessThanOrEqual(p); expect(f.high[i]).toBeGreaterThanOrEqual(p); });
    expect(forecastSeries([1, 2, 3, 4, 5, 6, 7, 8], 3).method).toContain('damped');
  });
  it('12-month forecast is produced', () => {
    expect(bundle.forecast.sales.point).toHaveLength(12);
    expect(bundle.forecast.drivers.length).toBeGreaterThan(0);
  });
});

describe('simulator', () => {
  const base = baseFromReport(bundle.report);
  it('baseline equals run-rate', () => {
    const p = project(base, [], 12);
    expect(p.sales[0]).toBeCloseTo(base.Rm, 3);
  });
  it('hiring reduces 12-month profit by exactly cost × months', () => {
    const r = simulate(base, [{ type: 'hire', count: 2, costPerMonth: 30000, startMonth: 1 }]);
    expect(r.summary.profit12.delta).toBeCloseTo(-2 * 30000 * 12, 0);
  });
  it('a price rise with volume loss changes profit as expected', () => {
    const r = simulate(base, [{ type: 'price', pricePct: 5, volumeLossPct: 3, startMonth: 1 }]);
    const expected = 12 * (base.Rm * 1.05 * 0.97 - base.Rm * 0.97 * base.vcRatio - base.Rm + base.Rm * base.vcRatio);
    expect(r.summary.profit12.delta).toBeCloseTo(expected, 0);
  });
  it('a loan raises cash and debt and reports DSCR', () => {
    const r = simulate(base, [{ type: 'loan', amount: 500000, ratePct: 12, tenureMonths: 24, startMonth: 1, purpose: 'cash' }]);
    expect(r.summary.debtEnd.scenario).toBeGreaterThan(0);
    expect(r.summary.cashEnd.scenario).toBeGreaterThan(r.summary.cashEnd.baseline - 500000);
  });
  it('does not double-count interest on a new loan and caps principal so debt stays non-negative', () => {
    const b = { ...base, debt: 0, principalPerMonth: 0, cash: 100000 };
    const p = project(b, [{ type: 'loan', amount: 120000, ratePct: 12, tenureMonths: 12, startMonth: 1, purpose: 'cash' }], 12);
    expect(p.interest[0]).toBeCloseTo(1200, 2);
    expect(p.interest[1]).toBeCloseTo(1105.38, 2);
    expect(p.debt.every((d) => d >= -1e-6)).toBe(true);
  });
  it('stress test is reproducible and ordered', () => {
    const a = stressTest(base, { sales: bundle.monthly.sales }, { runs: 500, seed: 7 });
    const b = stressTest(base, { sales: bundle.monthly.sales }, { runs: 500, seed: 7 });
    expect(a.profit.p50).toBe(b.profit.p50);
    expect(a.profit.p5).toBeLessThanOrEqual(a.profit.p50);
    expect(a.profit.p50).toBeLessThanOrEqual(a.profit.p95);
  });
  it('goal planner solves for each lever', () => {
    const g = planGoal(base, base.Rm * 12 * 0.5);
    expect(g.gap).toBeGreaterThan(0);
    const price = g.levers.find((l) => l.key === 'price')!;
    expect(price.neededPct * base.Rm * 12).toBeCloseTo(g.gap, 0);
  });
});

describe('advisory layer', () => {
  const mine: Metrics = { ...bundle.metrics };
  const peer = (d: number): Metrics => ({ ...mine, cmPct: mine.cmPct + d, dso: (mine.dso ?? 40) + d * 100 });
  it('shows benchmarks only with at least 5 peers', () => {
    expect(benchmark(mine, [peer(0.01), peer(0.02)])).toBeNull();
    const rows = benchmark(mine, [-0.04, -0.02, 0, 0.02, 0.04, 0.06].map(peer))!;
    expect(rows.find((r) => r.key === 'cmPct')!.n).toBe(6);
  });
  it('raises alerts when collections slip and margin drops', () => {
    const prior = [1, 2, 3].map((i) => ({ ...mine, period: `2025-0${i}`, dso: 40, cmPct: 0.4 }));
    const a = evaluateAlerts({ ...mine, dso: 60, cmPct: 0.3 }, prior).map((x) => x.key);
    expect(a).toContain('dso-slip'); expect(a).toContain('margin-drop');
  });
  it('drills a ledger down to vouchers and ties to the ledger total', () => {
    const t = traceLedger(ix, 'Rent', books.from, books.to, 0, 500);
    expect(t.count).toBe(12);
    expect(t.total).toBe(600000);
    expect(t.months.reduce((s, m) => s + m.amount, 0)).toBe(600000);
  });
  it('builds the five health sections with real ageing and supplier concentration', () => {
    const hv = bundle.healthView;
    expect(hv.sections.map((s) => s.n)).toEqual([1, 2, 3, 4, 5]);
    expect(hv.sections[2].items[0].headline).toMatch(/×|0×/);
    expect(bundle.suppliers == null || bundle.suppliers.top3 <= 1).toBe(true);
    expect(bundle.ageing.ar.length).toBe(4);
  });
  it('ranks findings with a verified-data indicator and no crash', () => {
    expect(bundle.findings.length).toBeGreaterThan(3);
    expect(bundle.reconcile.status).toBe('verified');
    expect(computeBS(ix, books.to).asOf).toBe(books.to);
  });
});
