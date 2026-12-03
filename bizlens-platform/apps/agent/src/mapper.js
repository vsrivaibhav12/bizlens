// Turns the connector's faithful Tally translation into the compact books shape BizLens stores.
// Sign convention for BizLens: DEBIT = +, CREDIT = −, in rupees.
import { voucherIdentity } from './translator.js';

const CONTROL = /[\u0000-\u001f\u007f]/g;
export const cleanName = (s) => String(s ?? '').replace(CONTROL, '').trim();

/** Tally reports a top-level group's parent as "<control char> Primary". */
export function normParent(p) {
  const t = cleanName(p);
  return !t || t.toLowerCase() === 'primary' ? null : t;
}

const toNum = (s) => {
  if (s === null || s === undefined) return 0;
  const n = Number(String(s).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** " 10 Nos" → { n: 10, unit: 'Nos' }; "10.00/Nos" → { n: 10, unit: 'Nos' } */
export function parseQty(s) {
  const m = /(-?\d[\d,]*\.?\d*|-?\.\d+)\s*\/?\s*([A-Za-z][A-Za-z.%\s]*)?/.exec(String(s ?? ''));
  if (!m) return { n: 0, unit: null };
  return { n: toNum(m[1]), unit: m[2] ? m[2].trim() : null };
}

/** { amount: '1200.5', side: 'debit' | 'credit' | null } → signed number (debit +). */
export function signedBalance(b) {
  if (!b || b.amount === null || b.amount === undefined) return null;
  const a = toNum(b.amount);
  return b.side === 'credit' ? -a : a;
}

const days = (s) => { const m = /(\d+)\s*Day/i.exec(String(s ?? '')); return m ? Number(m[1]) : null; };

export function mapGroups(rows) {
  return rows.filter((g) => g.name).map((g) => ({ name: cleanName(g.name), parent: normParent(g.parent) }));
}

const BASE = { sales: 'sales', purchase: 'purchase', receipt: 'receipt', payment: 'payment', journal: 'journal', contra: 'contra', 'credit note': 'creditnote', 'debit note': 'debitnote' };

/** Resolve a user-created voucher type (e.g. "Certificate" under "Sales") to its base type. */
export function baseTypeResolver(voucherTypes) {
  const parent = new Map(voucherTypes.map((v) => [cleanName(v.name).toLowerCase(), cleanName(v.parent).toLowerCase()]));
  return (name) => {
    let cur = cleanName(name).toLowerCase();
    for (let i = 0; i < 8 && cur; i++) {
      if (BASE[cur]) return BASE[cur];
      cur = parent.get(cur) ?? '';
    }
    return 'other';
  };
}

/** `balances` = report for the whole window (gives each ledger's opening); `closings` = report for the financial year containing the window end (gives Tally's own closing, which resets each year for P&L ledgers). */
export function mapLedgers(masters, balances, closings = balances) {
  const bal = new Map(balances.map((b) => [cleanName(b.name), b]));
  const cls = new Map(closings.map((b) => [cleanName(b.name), b]));
  return masters.filter((l) => l.name).map((l) => {
    const name = cleanName(l.name);
    const b = bal.get(name);
    return {
      name,
      parent: normParent(l.parent) ?? '',
      opening: signedBalance(b?.openingBalance) ?? 0,
      reportedClosing: signedBalance((cls.get(name) ?? b)?.closingBalance),
      gstin: l.partyGstin ?? null,
      creditPeriodDays: days(l.billCreditPeriod)
    };
  });
}

export function mapStock(rows) {
  return rows.filter((s) => s.name).map((s) => {
    const oq = parseQty(s.openingQuantity), cq = parseQty(s.closingQuantity);
    return {
      name: cleanName(s.name), unit: s.baseUnits ?? oq.unit ?? cq.unit ?? null,
      openingQty: oq.n, openingValue: Math.abs(toNum(s.openingValue)),
      closingQty: cq.n, closingValue: Math.abs(toNum(s.closingValue))
    };
  });
}

export function mapPendingBills(rows) {
  const out = [];
  for (const b of rows) {
    const amount = signedBalance(b.closingBalance);
    if (!b.ledgerName || amount === null || amount === 0) continue;
    out.push({ ledger: cleanName(b.ledgerName), ref: b.reference ?? '', billDate: b.billDate, dueDate: b.dueDate, creditPeriodDays: b.creditPeriodDays, amount, isAdvance: !!b.isAdvance });
  }
  return out;
}

const sideAmt = (e) => toNum(e.debit) - toNum(e.credit);
const entryOf = (e) => ({
  ledger: cleanName(e.ledgerName),
  amount: sideAmt(e),
  bills: (e.billAllocations ?? []).filter((b) => b.name).map((b) => ({ ref: b.name, type: b.billType ?? '', amount: sideAmt(b) }))
});

/** Returns null for vouchers that cannot be identified or dated (they are counted by the caller). */
export function mapVoucher(v, baseOf) {
  const id = voucherIdentity(v);
  if (!id || !v.date) return null;
  let entries = v.ledgerEntries.filter((e) => e.ledgerName).map(entryOf);
  const net = entries.reduce((t, e) => t + e.amount, 0);
  // Stock-style invoices can carry their income/expense postings only inside the inventory lines.
  if (Math.abs(net) > 0.005) {
    const alloc = v.inventoryLines.flatMap((l) => l.accountingAllocations ?? []).filter((e) => e.ledgerName).map(entryOf);
    const withAlloc = entries.concat(alloc);
    if (Math.abs(withAlloc.reduce((t, e) => t + e.amount, 0)) < Math.abs(net)) entries = withAlloc;
  }
  const inventory = v.inventoryLines.map((l) => {
    const q = parseQty(l.billedQuantity ?? l.actualQuantity);
    return { item: cleanName(l.stockItemName), qty: Math.abs(q.n), rate: Math.abs(parseQty(l.rate).n), amount: Math.abs(toNum(l.amount)), unit: q.unit ?? l.unit ?? parseQty(l.rate).unit };
  });
  return {
    id, date: v.date, type: v.voucherType ?? '', baseType: baseOf(v.voucherType ?? ''), number: v.voucherNumber ?? '',
    party: v.partyName ?? null, narration: v.narration ?? '', cancelled: !!v.isCancelled, optional: !!v.isOptional,
    entries: v.isCancelled ? [] : entries, inventory: v.isCancelled ? [] : inventory
  };
}
