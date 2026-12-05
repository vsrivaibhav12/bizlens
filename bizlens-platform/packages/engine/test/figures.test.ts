import { describe, expect, it } from 'vitest';
import { analyseManual, analyseTally, explainManual, explainTally, figureInfo, type PageStory } from '../src/index.ts';
import { makeBooks } from './fixtures.ts';

const UNITS = ['rupees', 'rupeesPerMonth', 'per100', 'percent', 'days', 'times', 'week'];
const lines = (s: Partial<Record<string, PageStory>>) => Object.values(s).flatMap((p) => [p!.answer, ...p!.meaning]);

describe('what each quoted figure is called and where it comes from', () => {
  const stories = [1, 2, 3].map((seed) => { const { ix, bundle } = analyseTally(makeBooks({ months: 14, seed })); return explainTally(ix, bundle); });
  const per = (k: number) => ({ periodEnd: `2026-0${k + 1}-28`, label: `M${k}`, months: 1, inputs: { M: 1, R: 100000, VC: 60000, FC: 25000, PUR: 50000, INT: 0, BS_CASH: 4000, BS_INV: 5000, BS_AR: 8000, BS_AP: 6000, BS_EQ: 40000, BS_STB: 0, BS_LTB: 0 } });
  const manual = explainManual(analyseManual('x', [0, 1, 2, 3].map(per)));

  it('gives every figure in every story a plain label and a unit', () => {
    const figs = [...stories, manual].flatMap((s) => lines(s)).flatMap((l) => l.figures);
    expect(figs.length).toBeGreaterThan(20);
    for (const f of figs as any[]) {
      expect(f.label, f.key).toBeTruthy();
      expect(UNITS, f.key).toContain(f.unit);
      expect(f.label, f.key).not.toMatch(/—/);
    }
  });
  it('knows every figure key the engine can quote', () => {
    for (const k of ['salesPerMonth', 'profitPerMonth', 'variablePer100', 'fixedPer100', 'taxPer100', 'profitPer100', 'costsPer100', 'otherIncomePer100', 'breakEvenSales', 'marginOfSafety', 'topCustomerShare', 'totalOutstanding', 'totalOverdue', 'top3Share', 'stockValue', 'deadValue', 'deadShare', 'excessValue', 'minCash', 'minWeek', 'conservativeMinCash', 'collectionsAtRisk', 'headroom', 'loanCover', 'tenPercentSales', 'onePercentPrice', 'customerDays:A', 'customerLoss:A', 'itemMargin:A', 'itemShare:A', 'itemPrice:A', 'fixedLedger:A', 'variableLedger:A'])
      expect(figureInfo(k), k).not.toBeNull();
    expect(figureInfo('nonsense')).toBeNull();
  });
  it('points a figure at the ledger, item or total it can be traced to', () => {
    expect(figureInfo('customerDays:Alpha Traders')).toMatchObject({ label: 'Days Alpha Traders takes to pay', unit: 'days', source: { kind: 'ledger', name: 'Alpha Traders' } });
    expect(figureInfo('itemMargin:Widget')).toMatchObject({ unit: 'percent', source: { kind: 'item', name: 'Widget' } });
    expect(figureInfo('fixedLedger:Rent')).toMatchObject({ unit: 'rupeesPerMonth', source: { kind: 'ledger', name: 'Rent' } });
    expect(figureInfo('salesPerMonth')?.source).toEqual({ kind: 'figure', key: 'revenue', label: 'Sales' });
    expect(figureInfo('totalOutstanding')?.source).toEqual({ kind: 'figure', key: 'receivables', label: 'Owed to you' });
    expect(figureInfo('minCash')?.source).toBeUndefined();
  });
  it('keeps a name that contains a colon intact', () => {
    expect(figureInfo('customerDays:Acme: North')?.source).toEqual({ kind: 'ledger', name: 'Acme: North' });
  });
});
