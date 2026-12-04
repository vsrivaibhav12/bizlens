import { BooksIndex } from './books.ts';
import { computeBS } from './bs.ts';
import { classifyCosts } from './classify.ts';
import { computePL } from './pl.ts';
import { addDays, fmtInr } from './util.ts';
import type { ClassOverride, Finding } from './types.ts';

export interface BridgeStep { key: string; label: string; amount: number; kind: 'start' | 'profit' | 'noncash' | 'wc' | 'invest' | 'finance' | 'other' | 'end'; hint?: string }

export interface CashBridge {
  from: string; to: string;
  openingCash: number; closingCash: number;
  steps: BridgeStep[];
  /** net profit vs net cash movement */
  profit: number; cashChange: number; residual: number;
  headline: string;
}

/** "Where did my profit go?": net profit → change in cash, step by step, from two balance sheets. */
export function cashBridge(ix: BooksIndex, from: string, to: string, overrides: ClassOverride[] = []): CashBridge {
  // position the day before the window starts (= master opening balances when from <= books.from)
  const startBS = computeBS(ix, addDays(from, -1));
  const end = computeBS(ix, to);
  const pl = computePL(ix, from, to);
  const cls = classifyCosts(ix, from, to, overrides);
  const dep = cls.filter((c) => c.cls === 'depreciation').reduce((t, c) => t + ix.movement(c.ledger, from, to), 0);

  const d = (a: number, b: number) => b - a;
  const dAR = d(startBS.receivables, end.receivables);
  const dInv = d(startBS.inventory, end.inventory);
  const dOCA = d(startBS.otherCurrentAssets + startBS.loansAdvances + startBS.supplierAdvances + startBS.otherAssets, end.otherCurrentAssets + end.loansAdvances + end.supplierAdvances + end.otherAssets);
  const dAP = d(startBS.payables, end.payables);
  const dOCL = d(startBS.dutiesTaxes + startBS.otherCurrentLiabilities + startBS.provisions + startBS.customerAdvances, end.dutiesTaxes + end.otherCurrentLiabilities + end.provisions + end.customerAdvances);
  const capex = d(startBS.fixedAssets + startBS.investments, end.fixedAssets + end.investments) + dep; // gross additions
  const dDebt = d(startBS.shortTermBorrowings + startBS.longTermBorrowings, end.shortTermBorrowings + end.longTermBorrowings);
  const equityOther = d(startBS.equity, end.equity) - pl.netProfit; // capital introduced / drawings

  const openingCash = startBS.cash + startBS.bank;
  const closingCash = end.cash + end.bank;
  const cashChange = closingCash - openingCash;

  const steps: BridgeStep[] = [
    { key: 'open', label: 'Opening cash & bank', amount: openingCash, kind: 'start' },
    { key: 'profit', label: 'Net profit', amount: pl.netProfit, kind: 'profit' },
    { key: 'dep', label: 'Add back depreciation (non-cash)', amount: dep, kind: 'noncash' },
    { key: 'ar', label: dAR > 0 ? 'Stuck in receivables' : 'Released from receivables', amount: -dAR, kind: 'wc', hint: 'Customers owe more / less than before' },
    { key: 'inv', label: dInv > 0 ? 'Locked in stock' : 'Released from stock', amount: -dInv, kind: 'wc' },
    { key: 'oca', label: 'Other assets, advances & deposits', amount: -dOCA, kind: 'wc' },
    { key: 'ap', label: dAP > 0 ? 'Supplier credit (payables up)' : 'Paid down suppliers', amount: dAP, kind: 'wc' },
    { key: 'ocl', label: 'Taxes, provisions & other liabilities', amount: dOCL, kind: 'wc' },
    { key: 'capex', label: 'Spent on fixed assets & investments', amount: -capex, kind: 'invest' },
    { key: 'debt', label: dDebt >= 0 ? 'Borrowed (net)' : 'Loans repaid (net)', amount: dDebt, kind: 'finance' },
    { key: 'eq', label: equityOther >= 0 ? 'Capital introduced' : 'Owner withdrawals / distributions', amount: equityOther, kind: 'finance' }
  ];
  const explained = steps.slice(1).reduce((t, s) => t + s.amount, 0);
  const residual = cashChange - explained;
  if (Math.abs(residual) > 1) steps.push({ key: 'res', label: 'Unreconciled difference', amount: residual, kind: 'other', hint: 'Books do not fully reconcile. Check Data and trust.' });
  steps.push({ key: 'close', label: 'Closing cash & bank', amount: closingCash, kind: 'end' });

  const wcTotal = -dAR - dInv - dOCA + dAP + dOCL;
  const biggest = [...steps.filter((s) => s.kind === 'wc' || s.kind === 'invest' || s.kind === 'finance')].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
  const headline = pl.netProfit > 0 && cashChange < pl.netProfit * 0.5
    ? `Profit was ${fmtInr(pl.netProfit)}, but cash moved only ${fmtInr(cashChange)}. The biggest drain: ${biggest?.label.toLowerCase() ?? 'working capital'} (${fmtInr(biggest?.amount ?? 0)}).`
    : pl.netProfit <= 0 && cashChange >= 0
      ? `Books show a loss of ${fmtInr(-pl.netProfit)}, yet cash grew by ${fmtInr(cashChange)}, funded by ${wcTotal > 0 ? 'working-capital release' : 'financing'}, which is not sustainable.`
      : `Profit of ${fmtInr(pl.netProfit)} turned into a cash change of ${fmtInr(cashChange)}.`;
  return { from, to, openingCash, closingCash, steps, profit: pl.netProfit, cashChange, residual, headline };
}

export function cashBridgeFindings(b: CashBridge): Finding[] {
  const out: Finding[] = [];
  if (b.profit > 0 && b.cashChange < b.profit * 0.4) {
    out.push({ id: 'cash-conversion', area: 'cash', severity: b.cashChange < 0 ? 'critical' : 'warning', title: 'Profit is not turning into cash', detail: b.headline, impact: Math.abs(b.profit - b.cashChange), action: 'Open the cash bridge: collect from the largest overdue debtors and review stock levels.' });
  }
  if (Math.abs(b.residual) > Math.max(1000, Math.abs(b.profit) * 0.02)) {
    out.push({ id: 'bridge-gap', area: 'data', severity: 'info', title: 'Cash bridge does not fully reconcile', detail: `An unexplained difference of ${fmtInr(b.residual)} remains between profit-based cash and actual cash.`, impact: 0 });
  }
  return out;
}
