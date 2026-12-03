// Shared types. Sign convention everywhere: DEBIT = +, CREDIT = −, amounts in rupees.

export interface GroupDef { name: string; parent: string | null }

export interface LedgerDef {
  name: string;
  parent: string;
  /** signed balance at the start of the data window (books.from) */
  opening: number;
  /** signed closing balance at books.to as REPORTED BY TALLY (null if unknown) — used for reconciliation */
  reportedClosing?: number | null;
  gstin?: string | null;
  creditPeriodDays?: number | null;
}

export interface VoucherEntry {
  ledger: string;
  amount: number; // signed, debit +
  /** bill allocations on this entry */
  bills?: { ref: string; type: string; amount: number }[];
}

export interface InventoryLine {
  item: string;
  qty: number;
  rate: number;
  amount: number; // absolute value
  unit?: string | null;
}

export type BaseType =
  | 'sales' | 'purchase' | 'receipt' | 'payment' | 'journal' | 'contra'
  | 'creditnote' | 'debitnote' | 'other';

export interface Voucher {
  id: string; // stable id (guid)
  date: string; // YYYY-MM-DD
  type: string; // as named in Tally
  baseType: BaseType;
  number: string;
  party: string | null;
  narration: string;
  cancelled: boolean;
  optional: boolean;
  entries: VoucherEntry[];
  inventory: InventoryLine[];
}

export interface PendingBill {
  ledger: string;
  ref: string;
  billDate: string | null;
  dueDate: string | null;
  creditPeriodDays: number | null;
  /** signed: debit(+) = receivable from customer, credit(−) = payable to supplier */
  amount: number;
  isAdvance: boolean;
}

export interface StockItemDef {
  name: string;
  unit?: string | null;
  openingQty: number; openingValue: number;
  closingQty: number; closingValue: number;
}

export interface Books {
  company: string;
  from: string; // window start
  to: string; // window end
  asOf: string; // date the pending bills / closing balances refer to (normally = to)
  groups: GroupDef[];
  ledgers: LedgerDef[];
  vouchers: Voucher[];
  pendingBills: PendingBill[];
  stock: StockItemDef[];
}

export type Severity = 'critical' | 'warning' | 'info' | 'positive';

export interface Finding {
  id: string;
  area: string;
  severity: Severity;
  title: string;
  detail: string;
  /** approximate rupee impact (annualised where meaningful), used for ranking */
  impact: number;
  action?: string;
  evidence?: Record<string, unknown>;
}

export type CostClass = 'variable' | 'fixed' | 'semi' | 'interest' | 'depreciation' | 'ignore';

/** Special characteristics that sit on top of the fixed/variable behaviour. */
export type CostTag = 'interest' | 'noncash' | 'tax' | 'oneoff' | 'ignore';
export const COST_TAGS: CostTag[] = ['interest', 'noncash', 'tax', 'oneoff', 'ignore'];

export interface ClassOverride { ledger: string; cls: CostClass; varShare?: number; tags?: CostTag[] }
