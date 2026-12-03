import { BooksIndex, type Kind } from './books.ts';
import { monthOf, monthRange, round } from './util.ts';

export interface PLLine { ledger: string; amount: number; kind: Kind }

export interface PL {
  from: string; to: string;
  revenue: number; // net of credit notes
  directIncome: number;
  openingStock: number; closingStock: number;
  purchases: number; directExpenses: number;
  cogs: number; // opening + purchases + direct − closing
  grossProfit: number; grossMargin: number;
  indirectExpenses: number; indirectIncome: number;
  netProfit: number; netMargin: number;
  lines: { sales: PLLine[]; purchase: PLLine[]; direct_exp: PLLine[]; indirect_exp: PLLine[]; direct_inc: PLLine[]; indirect_inc: PLLine[] };
}

/** Positive numbers for incomes, positive numbers for expenses (i.e. magnitudes). */
export function computePL(ix: BooksIndex, from: string, to: string): PL {
  const mk = (kind: Kind, sign: 1 | -1): PLLine[] =>
    ix.ledgersOfKind(kind)
      .map((ledger) => ({ ledger, amount: sign * ix.movement(ledger, from, to), kind }))
      .filter((l) => Math.abs(l.amount) > 0.005)
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const sales = mk('sales', -1), purchase = mk('purchase', 1), direct_exp = mk('direct_exp', 1);
  const indirect_exp = mk('indirect_exp', 1), direct_inc = mk('direct_inc', -1), indirect_inc = mk('indirect_inc', -1);
  const tot = (a: PLLine[]) => a.reduce((t, x) => t + x.amount, 0);

  let openingStock = 0, closingStock = 0;
  for (const s of ix.books.stock) { openingStock += s.openingValue; closingStock += s.closingValue; }
  if (!ix.books.stock.length) {
    // fall back to Stock-in-Hand ledger balances (opening only is known from masters)
    for (const l of ix.ledgersOfKind('stock')) openingStock += ix.openingOf(l);
    closingStock = openingStock;
  }
  const revenue = tot(sales), directIncome = tot(direct_inc);
  const purchases = tot(purchase), directExpenses = tot(direct_exp);
  const cogs = openingStock + purchases + directExpenses - closingStock;
  const grossProfit = revenue + directIncome - cogs;
  const indirectExpenses = tot(indirect_exp), indirectIncome = tot(indirect_inc);
  const netProfit = grossProfit + indirectIncome - indirectExpenses;
  return {
    from, to, revenue, directIncome, openingStock, closingStock, purchases, directExpenses, cogs,
    grossProfit, grossMargin: revenue > 0 ? grossProfit / revenue : 0,
    indirectExpenses, indirectIncome, netProfit, netMargin: revenue > 0 ? netProfit / revenue : 0,
    lines: { sales, purchase, direct_exp, indirect_exp, direct_inc, indirect_inc }
  };
}

export interface MonthlyPL {
  months: string[];
  sales: number[]; // net revenue
  purchases: number[]; directExp: number[]; indirectExp: number[]; indirectInc: number[];
  /** simple operating result per month on purchase basis (no stock adjustment) */
  result: number[];
  byLedger: Record<string, number[]>; // magnitude per month for expense/income ledgers
}

export function monthlyPL(ix: BooksIndex, from: string, to: string): MonthlyPL {
  const months = monthRange(monthOf(from), monthOf(to));
  const series = (kinds: Kind[], sign: 1 | -1) => months.map((m) => {
    let t = 0;
    for (const l of ix.ledgersOfKind(...kinds)) t += (ix.monthlyMovement(l).get(m) ?? 0);
    return sign * t;
  });
  const sales = series(['sales'], -1);
  const purchases = series(['purchase'], 1), directExp = series(['direct_exp'], 1);
  const indirectExp = series(['indirect_exp'], 1), indirectInc = series(['indirect_inc', 'direct_inc'], -1);
  const byLedger: Record<string, number[]> = {};
  for (const l of ix.ledgersOfKind('sales', 'purchase', 'direct_exp', 'indirect_exp', 'direct_inc', 'indirect_inc')) {
    const sign = ix.kindOf(l) === 'sales' || ix.kindOf(l).endsWith('_inc') ? -1 : 1;
    const arr = months.map((m) => sign * (ix.monthlyMovement(l).get(m) ?? 0));
    if (arr.some((x) => Math.abs(x) > 0.005)) byLedger[l] = arr;
  }
  const result = months.map((_, i) => sales[i] + indirectInc[i] - purchases[i] - directExp[i] - indirectExp[i]);
  return { months, sales, purchases, directExp, indirectExp, indirectInc, result, byLedger };
}

export const plSummaryRounded = (pl: PL) => ({ ...pl, revenue: round(pl.revenue), netProfit: round(pl.netProfit) });
