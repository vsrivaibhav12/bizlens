import { BooksIndex, type Kind } from './books.ts';
import type { ClassicInputs } from './classic.ts';
import { classifyCosts, splitCosts } from './classify.ts';
import { computePL } from './pl.ts';
import { monthsInPeriod, round } from './util.ts';
import type { ClassOverride } from './types.ts';

export interface BSLine { ledger: string; amount: number; kind: Kind }

export interface BS {
  asOf: string;
  cash: number; bank: number; inventory: number;
  receivables: number; otherCurrentAssets: number; loansAdvances: number;
  fixedAssets: number; investments: number; otherAssets: number;
  payables: number; dutiesTaxes: number; otherCurrentLiabilities: number; provisions: number;
  shortTermBorrowings: number; longTermBorrowings: number;
  customerAdvances: number; supplierAdvances: number;
  equity: number; profitToDate: number;
  totalAssets: number; totalLiabilities: number;
  /** assets − liabilities − equity; ≈ 0 when the books are internally consistent */
  imbalance: number;
  lines: Record<string, BSLine[]>;
}

/** Balance sheet at a date. Magnitudes: assets positive, liabilities positive, equity positive. */
export function computeBS(ix: BooksIndex, asOf: string): BS {
  const { books } = ix;
  const lines: Record<string, BSLine[]> = {};
  const push = (bucket: string, ledger: string, amount: number, kind: Kind) => {
    if (Math.abs(amount) < 0.005) return;
    (lines[bucket] ??= []).push({ ledger, amount, kind });
  };
  const acc: Record<string, number> = {};
  const add = (k: string, v: number) => { acc[k] = (acc[k] ?? 0) + v; };

  let stockLedgerBal = 0;
  for (const name of ix.allLedgerNames()) {
    const kind = ix.kindOf(name);
    if (ix.isNominal(name)) continue;
    const bal = ix.balanceAt(name, asOf);
    switch (kind) {
      case 'cash': add('cash', bal); push('cash', name, bal, kind); break;
      case 'bank':
        if (bal >= 0) { add('bank', bal); push('bank', name, bal, kind); }
        else { add('stb', -bal); push('shortTermBorrowings', name, -bal, kind); }
        break;
      case 'stock': stockLedgerBal += bal; break;
      case 'debtors':
        if (bal >= 0) { add('ar', bal); push('receivables', name, bal, kind); }
        else { add('custAdv', -bal); push('customerAdvances', name, -bal, kind); }
        break;
      case 'creditors':
        if (bal <= 0) { add('ap', -bal); push('payables', name, -bal, kind); }
        else { add('suppAdv', bal); push('supplierAdvances', name, bal, kind); }
        break;
      case 'fixed_asset': add('fa', bal); push('fixedAssets', name, bal, kind); break;
      case 'investment': add('invest', bal); push('investments', name, bal, kind); break;
      case 'other_ca': case 'deposits': add('oca', bal); push('otherCurrentAssets', name, bal, kind); break;
      case 'loans_adv': add('loans', bal); push('loansAdvances', name, bal, kind); break;
      case 'duties_taxes': add('duties', -bal); push('dutiesTaxes', name, -bal, kind); break;
      case 'other_cl': add('ocl', -bal); push('otherCurrentLiabilities', name, -bal, kind); break;
      case 'provisions': add('prov', -bal); push('provisions', name, -bal, kind); break;
      case 'bank_od': add('stb', -bal); push('shortTermBorrowings', name, -bal, kind); break;
      case 'loan_secured': case 'loan_unsecured': {
        // names like "CC", "OD", "Overdraft", "Cash Credit" are short-term
        if (/\b(cc|od|occ)\b|overdraft|cash credit|working capital/i.test(name)) { add('stb', -bal); push('shortTermBorrowings', name, -bal, kind); }
        else { add('ltb', -bal); push('longTermBorrowings', name, -bal, kind); }
        break;
      }
      case 'capital': case 'reserves': case 'pl': add('equityBase', -bal); push('equity', name, -bal, kind); break;
      case 'misc_exp': case 'suspense': case 'other': add('otherAssets', bal); push('otherAssets', name, bal, kind); break;
    }
  }

  // stock: use valuation from stock items when we have it, else the ledger balance
  const stockItems = books.stock;
  const openingStock = stockItems.length ? stockItems.reduce((t, s) => t + s.openingValue, 0) : stockLedgerBal;
  const inventory = stockItems.length ? (asOf < books.from ? openingStock : stockItems.reduce((t, s) => t + s.closingValue, 0)) : stockLedgerBal;
  if (inventory) push('inventory', stockItems.length ? 'Closing stock (valuation)' : 'Stock-in-Hand', inventory, 'stock');

  // cumulative profit to date = −Σ nominal (opening + movement) + change in stock valuation
  let nominal = 0;
  for (const name of ix.allLedgerNames()) if (ix.isNominal(name)) nominal += ix.openingOf(name) + ix.movement(name, books.from, asOf);
  const profitToDate = -nominal + (inventory - openingStock);
  if (Math.abs(profitToDate) > 0.005) push('equity', 'Profit / (loss) to date', profitToDate, 'pl');

  const receivables = acc.ar ?? 0, payables = acc.ap ?? 0;
  const equity = (acc.equityBase ?? 0) + profitToDate;
  const totalAssets = (acc.cash ?? 0) + (acc.bank ?? 0) + inventory + receivables + (acc.oca ?? 0) + (acc.loans ?? 0) + (acc.fa ?? 0) + (acc.invest ?? 0) + (acc.otherAssets ?? 0) + (acc.suppAdv ?? 0);
  const totalLiabilities = payables + (acc.duties ?? 0) + (acc.ocl ?? 0) + (acc.prov ?? 0) + (acc.stb ?? 0) + (acc.ltb ?? 0) + (acc.custAdv ?? 0);
  return {
    asOf, cash: acc.cash ?? 0, bank: acc.bank ?? 0, inventory, receivables,
    otherCurrentAssets: acc.oca ?? 0, loansAdvances: acc.loans ?? 0, fixedAssets: acc.fa ?? 0, investments: acc.invest ?? 0, otherAssets: acc.otherAssets ?? 0,
    payables, dutiesTaxes: acc.duties ?? 0, otherCurrentLiabilities: acc.ocl ?? 0, provisions: acc.prov ?? 0,
    shortTermBorrowings: acc.stb ?? 0, longTermBorrowings: acc.ltb ?? 0, customerAdvances: acc.custAdv ?? 0, supplierAdvances: acc.suppAdv ?? 0,
    equity, profitToDate, totalAssets, totalLiabilities, imbalance: totalAssets - totalLiabilities - equity, lines
  };
}

/** Build the classic KPI input set from Tally books for [from, to]. */
export function toClassicInputs(ix: BooksIndex, from: string, to: string, overrides: ClassOverride[] = []): { inputs: ClassicInputs; extra: { fixedCashPerMonth: number; interest: number; depreciation: number; bs: BS; split: ReturnType<typeof splitCosts> } } {
  const pl = computePL(ix, from, to);
  const cls = classifyCosts(ix, from, to, overrides);
  const split = splitCosts(cls, ix, from, to);
  const bs = computeBS(ix, to);
  const M = monthsInPeriod(from, to);
  const stockEffect = pl.openingStock - pl.closingStock; // + = stock consumed
  const VC = split.variable + stockEffect + pl.directIncome * -1; // direct income reduces cost
  const FCnoInt = split.fixed + split.depreciation;
  const otherIncome = pl.indirectIncome;
  const inputs: ClassicInputs = {
    M, R: round(pl.revenue), VC: round(VC), FC: round(FCnoInt), PUR: round(pl.purchases), INT: round(split.interest),
    FC_INCLUDES_INT: false, TP: 0, INV: 0, OI: round(otherIncome), NC: 0,
    BS_CASH: round(bs.cash + bs.bank), BS_INV: round(bs.inventory), BS_AR: round(bs.receivables),
    BS_OTHER_CA: round(bs.otherCurrentAssets + bs.supplierAdvances), BS_LOANS_ADV: round(bs.loansAdvances),
    BS_AP: round(bs.payables), BS_CLX: round(bs.dutiesTaxes + bs.otherCurrentLiabilities + bs.provisions + bs.customerAdvances),
    BS_STB: round(bs.shortTermBorrowings), BS_LTB: round(bs.longTermBorrowings), BS_OTHER_LIAB: 0,
    BS_EQ: round(bs.equity), REALISABLE_FA: round(bs.fixedAssets),
    AR_AGEING_AVAIL: 'no', AP_AGEING_AVAIL: 'no'
  };
  return { inputs, extra: { fixedCashPerMonth: (split.fixed + split.interest) / M, interest: split.interest, depreciation: split.depreciation, bs, split } };
}
