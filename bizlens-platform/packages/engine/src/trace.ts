import { BooksIndex } from './books.ts';
import { computeBS } from './bs.ts';
import { computePL } from './pl.ts';
import { monthOf, monthRange } from './util.ts';

export interface TraceVoucher { id: string; date: string; type: string; number: string; party: string | null; narration: string; amount: number; counter: string[] }
export interface LedgerTrace {
  ledger: string; kind: string; from: string; to: string;
  total: number; // signed (debit +)
  months: { month: string; amount: number }[];
  vouchers: TraceVoucher[]; count: number; offset: number; limit: number;
}

/** Drill down: a ledger's total → months → the vouchers behind it. */
export function traceLedger(ix: BooksIndex, ledger: string, from: string, to: string, offset = 0, limit = 100): LedgerTrace {
  const all = ix.vouchersFor(ledger, from, to);
  const mm = ix.monthlyMovement(ledger);
  const months = monthRange(monthOf(from), monthOf(to)).map((m) => ({ month: m, amount: mm.get(m) ?? 0 }));
  const vouchers = all.slice(offset, offset + limit).map(({ v, amount }) => ({
    id: v.id, date: v.date, type: v.type, number: v.number, party: v.party, narration: v.narration, amount,
    counter: [...new Set(v.entries.filter((e) => e.ledger !== ledger).map((e) => e.ledger))].slice(0, 4)
  }));
  return { ledger, kind: ix.kindOf(ledger), from, to, total: all.reduce((t, x) => t + x.amount, 0), months, vouchers, count: all.length, offset, limit };
}

export type FigureKey = 'revenue' | 'purchases' | 'direct_expenses' | 'indirect_expenses' | 'indirect_income' | 'direct_income' | 'receivables' | 'payables' | 'cash' | 'inventory' | 'borrowings' | 'equity' | 'fixed_assets';

/** Which ledgers make up a headline figure. */
export function traceFigure(ix: BooksIndex, key: FigureKey, from: string, to: string): { key: FigureKey; total: number; ledgers: { ledger: string; amount: number }[] } {
  const pl = computePL(ix, from, to);
  const bs = computeBS(ix, to);
  const plMap: Record<string, keyof typeof pl.lines> = { revenue: 'sales', purchases: 'purchase', direct_expenses: 'direct_exp', indirect_expenses: 'indirect_exp', indirect_income: 'indirect_inc', direct_income: 'direct_inc' };
  if (plMap[key]) {
    const ls = pl.lines[plMap[key]];
    return { key, total: ls.reduce((t, l) => t + l.amount, 0), ledgers: ls.map((l) => ({ ledger: l.ledger, amount: l.amount })) };
  }
  const bsMap: Record<string, string[]> = { receivables: ['receivables'], payables: ['payables'], cash: ['cash', 'bank'], inventory: ['inventory'], borrowings: ['shortTermBorrowings', 'longTermBorrowings'], equity: ['equity'], fixed_assets: ['fixedAssets'] };
  const ls = (bsMap[key] ?? []).flatMap((b) => bs.lines[b] ?? []);
  return { key, total: ls.reduce((t, l) => t + l.amount, 0), ledgers: ls.map((l) => ({ ledger: l.ledger, amount: l.amount })).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)) };
}

export function traceVoucher(ix: BooksIndex, id: string) {
  const v = ix.books.vouchers.find((x) => x.id === id);
  return v ?? null;
}

export interface ItemTrace {
  item: string; from: string; to: string; count: number; offset: number; limit: number;
  /** units and value moved through sales and purchase vouchers in the period */
  sold: { qty: number; amount: number }; bought: { qty: number; amount: number };
  vouchers: { id: string; date: string; type: string; number: string; party: string | null; qty: number; rate: number; amount: number; kind: 'sale' | 'purchase' | 'other' }[];
}

/** Drill down for a stock item: the posted vouchers that moved it. */
export function traceItem(ix: BooksIndex, item: string, from: string, to: string, offset = 0, limit = 100): ItemTrace {
  const rows: ItemTrace['vouchers'] = [];
  const sold = { qty: 0, amount: 0 }, bought = { qty: 0, amount: 0 };
  for (const v of ix.posted) {
    if (v.date < from || v.date > to) continue;
    for (const l of v.inventory) {
      if (l.item !== item) continue;
      const kind = v.baseType === 'sales' || v.baseType === 'creditnote' ? 'sale' : v.baseType === 'purchase' || v.baseType === 'debitnote' ? 'purchase' : 'other';
      const sign = v.baseType === 'creditnote' || v.baseType === 'debitnote' ? -1 : 1;
      if (kind === 'sale') { sold.qty += sign * l.qty; sold.amount += sign * l.amount; } else if (kind === 'purchase') { bought.qty += sign * l.qty; bought.amount += sign * l.amount; }
      rows.push({ id: v.id, date: v.date, type: v.type, number: v.number, party: v.party, qty: sign * l.qty, rate: l.rate, amount: sign * l.amount, kind });
    }
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { item, from, to, count: rows.length, offset, limit, sold, bought, vouchers: rows.slice(offset, offset + limit) };
}
