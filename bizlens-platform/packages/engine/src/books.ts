import type { Books, Voucher } from './types.ts';
import { addDays, monthOf } from './util.ts';

export type Kind =
  | 'sales' | 'purchase' | 'direct_exp' | 'indirect_exp' | 'direct_inc' | 'indirect_inc'
  | 'bank' | 'cash' | 'debtors' | 'creditors' | 'stock' | 'fixed_asset' | 'investment'
  | 'other_ca' | 'loans_adv' | 'deposits' | 'duties_taxes' | 'other_cl' | 'provisions'
  | 'loan_secured' | 'loan_unsecured' | 'bank_od' | 'capital' | 'reserves' | 'suspense'
  | 'misc_exp' | 'pl' | 'other';

const GROUP_KIND: Record<string, Kind> = {
  'sales accounts': 'sales', 'purchase accounts': 'purchase',
  'direct expenses': 'direct_exp', 'expenses (direct)': 'direct_exp',
  'indirect expenses': 'indirect_exp', 'expenses (indirect)': 'indirect_exp',
  'direct incomes': 'direct_inc', 'income (direct)': 'direct_inc',
  'indirect incomes': 'indirect_inc', 'income (indirect)': 'indirect_inc',
  'bank accounts': 'bank', 'cash-in-hand': 'cash', 'sundry debtors': 'debtors', 'sundry creditors': 'creditors',
  'stock-in-hand': 'stock', 'fixed assets': 'fixed_asset', 'investments': 'investment',
  'current assets': 'other_ca', 'loans & advances (asset)': 'loans_adv', 'deposits (asset)': 'deposits',
  'duties & taxes': 'duties_taxes', 'current liabilities': 'other_cl', 'provisions': 'provisions',
  'secured loans': 'loan_secured', 'unsecured loans': 'loan_unsecured', 'loans (liability)': 'loan_unsecured',
  'bank od a/c': 'bank_od', 'bank occ a/c': 'bank_od',
  'capital account': 'capital', 'reserves & surplus': 'reserves', 'retained earnings': 'reserves',
  'suspense a/c': 'suspense', 'misc. expenses (asset)': 'misc_exp', 'branch / divisions': 'other'
};

export const PL_KINDS: Kind[] = ['sales', 'purchase', 'direct_exp', 'indirect_exp', 'direct_inc', 'indirect_inc'];
export const EXPENSE_KINDS: Kind[] = ['purchase', 'direct_exp', 'indirect_exp'];

export const fyStartOf = (iso: string): string => {
  const y = Number(iso.slice(0, 4));
  return iso >= `${y}-04-01` ? `${y}-04-01` : `${y - 1}-04-01`;
};

const isRoot = (p: string | null | undefined) => !p || p.replace(/[\u0000-\u001f]/g, '').trim().toLowerCase() === 'primary';

export class BooksIndex {
  readonly books: Books;
  private kinds = new Map<string, Kind>();
  private groupParent = new Map<string, string | null>();
  private ledgerParent = new Map<string, string>();
  /** posting vouchers only (non-cancelled, non-optional, balanced) */
  readonly posted: Voucher[];
  readonly skippedUnbalanced: number;
  private monthly = new Map<string, Map<string, number>>();
  private byLedger = new Map<string, { v: Voucher; amount: number }[]>();

  constructor(books: Books) {
    this.books = books;
    for (const g of books.groups) this.groupParent.set(g.name.toLowerCase(), g.parent);
    for (const l of books.ledgers) this.ledgerParent.set(l.name, l.parent);
    let skipped = 0;
    this.posted = [];
    for (const v of books.vouchers) {
      if (v.cancelled || v.optional || v.entries.length < 2) continue;
      const net = v.entries.reduce((t, e) => t + e.amount, 0);
      if (Math.abs(net) > 1) { skipped++; continue; }
      this.posted.push(v);
      for (const e of v.entries) {
        let m = this.monthly.get(e.ledger);
        if (!m) this.monthly.set(e.ledger, (m = new Map()));
        const ym = monthOf(v.date);
        m.set(ym, (m.get(ym) ?? 0) + e.amount);
        let arr = this.byLedger.get(e.ledger);
        if (!arr) this.byLedger.set(e.ledger, (arr = []));
        arr.push({ v, amount: e.amount });
      }
    }
    this.skippedUnbalanced = skipped;
  }

  kindOf(ledger: string): Kind {
    const hit = this.kinds.get(ledger);
    if (hit) return hit;
    let kind: Kind = 'other';
    if (/^profit\s*&\s*loss/i.test(ledger)) kind = 'pl';
    else {
      let g: string | null | undefined = this.ledgerParent.get(ledger);
      const seen = new Set<string>();
      while (g && !isRoot(g) && !seen.has(g.toLowerCase())) {
        const key = g.toLowerCase();
        seen.add(key);
        const k = GROUP_KIND[key];
        if (k) { kind = k; break; }
        g = this.groupParent.get(key);
      }
    }
    this.kinds.set(ledger, kind);
    return kind;
  }

  isNominal(ledger: string): boolean { return PL_KINDS.includes(this.kindOf(ledger)); }

  ledgersOfKind(...kinds: Kind[]): string[] {
    return this.books.ledgers.filter((l) => kinds.includes(this.kindOf(l.name))).map((l) => l.name);
  }

  /** all ledger names appearing in vouchers or masters */
  allLedgerNames(): string[] {
    const s = new Set(this.books.ledgers.map((l) => l.name));
    for (const k of this.monthly.keys()) s.add(k);
    return [...s];
  }

  openingOf(ledger: string): number {
    return this.books.ledgers.find((l) => l.name === ledger)?.opening ?? 0;
  }

  /** signed movement of a ledger between from..to inclusive */
  movement(ledger: string, from: string, to: string): number {
    const arr = this.byLedger.get(ledger);
    if (!arr) return 0;
    let t = 0;
    for (const x of arr) if (x.v.date >= from && x.v.date <= to) t += x.amount;
    return t;
  }

  monthlyMovement(ledger: string): Map<string, number> { return this.monthly.get(ledger) ?? new Map(); }

  /** balance-sheet closing balance at a date (opening at books.from + movement) */
  balanceAt(ledger: string, date: string): number {
    return this.openingOf(ledger) + this.movement(ledger, this.books.from, date);
  }

  vouchersFor(ledger: string, from: string, to: string) {
    return (this.byLedger.get(ledger) ?? [])
      .filter((x) => x.v.date >= from && x.v.date <= to)
      .sort((a, b) => (a.v.date < b.v.date ? -1 : a.v.date > b.v.date ? 1 : 0));
  }

  months(): string[] {
    const set = new Set<string>();
    for (const m of this.monthly.values()) for (const k of m.keys()) set.add(k);
    return [...set].sort();
  }
}

export interface ReconcileResult {
  status: 'verified' | 'differences' | 'unverifiable';
  checked: number;
  matched: number;
  mismatches: { ledger: string; computed: number; reported: number; diff: number }[];
  excluded: string[];
  unbalancedVouchers: number;
}

/**
 * Recompute each ledger's closing balance from vouchers and compare with what Tally itself reports.
 * Stock-in-hand and Profit & Loss A/c carry valuation effects and are excluded (named in `excluded`).
 */
export function reconcile(ix: BooksIndex, tolerance = 1): ReconcileResult {
  const { books } = ix;
  const mismatches: ReconcileResult['mismatches'] = [];
  const excluded: string[] = [];
  let checked = 0, matched = 0;
  const fy = fyStartOf(books.to);
  for (const l of books.ledgers) {
    if (l.reportedClosing == null) continue;
    const kind = ix.kindOf(l.name);
    if (kind === 'stock' || kind === 'pl') { excluded.push(l.name); continue; }
    let computed: number;
    if (ix.isNominal(l.name)) {
      computed = fy >= books.from ? ix.movement(l.name, fy, books.to) : l.opening + ix.movement(l.name, books.from, books.to);
    } else computed = l.opening + ix.movement(l.name, books.from, books.to);
    checked++;
    const diff = computed - l.reportedClosing;
    if (Math.abs(diff) <= tolerance) matched++;
    else mismatches.push({ ledger: l.name, computed, reported: l.reportedClosing, diff });
  }
  const status = checked === 0 ? 'unverifiable' : mismatches.length === 0 ? 'verified' : 'differences';
  return { status, checked, matched, mismatches: mismatches.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 50), excluded, unbalancedVouchers: ix.skippedUnbalanced };
}

export { addDays };
