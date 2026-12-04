import { BooksIndex } from './books.ts';
import { addDays, clamp, daysBetween, fmtInr, round, sum } from './util.ts';
import type { Finding, InventoryLine } from './types.ts';

interface Invoice { closedOn?: string; credit?: number; id: string; date: string; ref: string; gross: number; net: number; open: number; lines: InventoryLine[] }
interface Settlement { date: string; amount: number; voucherId: string; kind: 'receipt' | 'credit'; salesPart?: number; bills: { ref: string; type: string; amount: number }[] }

export interface CustomerRow {
  name: string;
  sales: number; invoices: number; shareOfSales: number;
  avgDaysToPay: number | null; creditPeriod: number; lateShare: number | null; trendDays: number | null;
  outstanding: number; overdue: number; over90: number;
  marginPct: number | null; contribution: number; creditCost: number; netContribution: number;
  suggestedCreditLimit: number;
  risk: 'low' | 'medium' | 'high'; riskReasons: string[];
  /** how receipts were matched to invoices: Tally bill references, FIFO fallback, or a mix */
  method: 'bill-reference' | 'fifo' | 'mixed';
  billShare: number;            // share of settled value matched through Tally bill references
  marginEstimated: boolean;     // true when item costs were unavailable (business-wide cost ratio used)
  returns: number;              // credit notes in the period
  onAccount: number;            // receipts not matched to any invoice (advances / on account)
  /** evidence behind the numbers */
  openInvoices: { ref: string; date: string; open: number; daysOld: number; voucherId: string }[];
  recentReceipts: { date: string; amount: number; voucherId: string; byRef: boolean }[];
}

/** how each past invoice ended up: used to estimate collection probabilities from the business's own history */
export interface InvoiceOutcome { due: string; closedOn: string | null; amount: number }

export interface CustomerAnalysis {
  outcomes: InvoiceOutcome[];
  rows: CustomerRow[];
  concentration: { top1: number; top3: number; top5: number; count: number };
  totalOutstanding: number; totalOverdue: number;
  /** sales not attributed to a named customer (cash / counter sales), included in the concentration denominator */
  unattributedSales: number; totalSales: number;
  /** customer dues vs the receivables ledgers in Tally */
  reconciliation: { computed: number; ledgerBalance: number; difference: number; matched: boolean };
  findings: Finding[];
  note: string;
}

export function analyseCustomers(ix: BooksIndex, from: string, to: string, opts: { businessSales?: number; variableCostRatio?: number; costOfDebt?: number; defaultCreditDays?: number } = {}): CustomerAnalysis {
  const { books } = ix;
  const costOfDebt = opts.costOfDebt ?? 0.12;
  const vcRatio = clamp(opts.variableCostRatio ?? 0.7, 0, 1.2);
  const defaultCredit = opts.defaultCreditDays ?? 30;

  // average purchase cost per unit by item (whole data window)
  const costAgg = new Map<string, { q: number; v: number }>();
  for (const v of ix.posted) if (v.baseType === 'purchase') for (const l of v.inventory) {
    const a = costAgg.get(l.item) ?? { q: 0, v: 0 }; a.q += l.qty; a.v += l.amount; costAgg.set(l.item, a);
  }
  const unitCost = (item: string) => { const a = costAgg.get(item); return a && a.q > 0 ? a.v / a.q : null; };

  const debtors = new Set(ix.ledgersOfKind('debtors'));
  const per = new Map<string, { inv: Invoice[]; set: Settlement[] }>();
  const get = (n: string) => { let x = per.get(n); if (!x) per.set(n, (x = { inv: [], set: [] })); return x; };

  // opening balances become an old invoice
  for (const l of books.ledgers) if (debtors.has(l.name) && l.opening > 0.5) {
    get(l.name).inv.push({ id: 'opening', date: addDays(books.from, -(opts.defaultCreditDays ?? 30) * 2), ref: 'Opening balance', gross: l.opening, net: 0, open: l.opening, lines: [] });
  }
  for (const v of ix.posted) {
    const salesNet = -sum(v.entries.filter((e) => ix.kindOf(e.ledger) === 'sales').map((e) => e.amount));
    for (const e of v.entries) {
      if (!debtors.has(e.ledger)) continue;
      const slot = get(e.ledger); const bills = e.bills ?? [];
      if (e.amount > 0 && (v.baseType === 'sales' || v.baseType === 'journal' || v.baseType === 'debitnote' || v.baseType === 'other')) {
        const gross = e.amount;
        const sharePartyLines = v.entries.filter((x) => debtors.has(x.ledger) && x.amount > 0).length;
        slot.inv.push({ id: v.id, date: v.date, ref: bills.find((b) => /new/i.test(b.type))?.ref || v.number, gross, net: v.baseType === 'sales' ? Math.max(0, salesNet) / sharePartyLines : 0, open: gross, lines: v.baseType === 'sales' ? v.inventory : [] });
      } else if (e.amount < 0) {
        const isCredit = v.baseType === 'creditnote';
        const salesPart = isCredit ? Math.max(0, sum(v.entries.filter((x) => ix.kindOf(x.ledger) === 'sales').map((x) => x.amount))) / Math.max(1, v.entries.filter((x) => debtors.has(x.ledger) && x.amount < 0).length) : 0;
        slot.set.push({ date: v.date, amount: -e.amount, voucherId: v.id, kind: isCredit ? 'credit' : 'receipt', bills, salesPart });
      }
      else if (e.amount > 0) { /* debit on receipt (refund) — ignore */ }
    }
  }

  const rows: CustomerRow[] = [];
  const outcomes: InvoiceOutcome[] = [];
  const asOf = books.asOf;
  const monthsSpan = Math.max(1, daysBetween(from, to) / 30);
  for (const [name, { inv, set }] of per) {
    const periodInv = inv.filter((i) => i.date >= from && i.date <= to);
    const returns = sum(set.filter((x) => x.kind === 'credit' && x.date >= from && x.date <= to).map((x) => x.salesPart ?? x.amount));
    const sales = Math.max(0, sum(periodInv.map((i) => i.net)) - returns);
    if (sales <= 0 && !inv.some((i) => i.open > 0)) continue;
    inv.sort((a, b) => (a.date < b.date ? -1 : 1));
    set.sort((a, b) => (a.date < b.date ? -1 : 1));
    // Settlement: Tally bill references first, FIFO only for whatever has no reference
    const paid: { days: number; amount: number; settledOn: string; credit: number; invDate: string }[] = [];
    const work = inv.map((i) => ({ ...i }));
    const ledgerDef = books.ledgers.find((l) => l.name === name);
    const credit = ledgerDef?.creditPeriodDays ?? books.pendingBills.find((b) => b.ledger === name)?.creditPeriodDays ?? defaultCredit;
    let byRefValue = 0, fifoValue = 0, onAccount = 0;
    const receipts: CustomerRow['recentReceipts'] = [];
    for (const s of set) {
      let left = s.amount;
      const apply = (i: (typeof work)[number], take: number, byRef: boolean) => {
        i.open -= take; left -= take;
        if (i.open <= 0.005) i.closedOn = s.date;
        if (byRef) byRefValue += take; else fifoValue += take;
        if (s.kind === 'receipt') { paid.push({ days: daysBetween(i.date, s.date), amount: take, settledOn: s.date, credit, invDate: i.date }); receipts.push({ date: s.date, amount: take, voucherId: s.voucherId, byRef }); }
      };
      for (const b of s.bills) {
        if (!/agst|against/i.test(b.type) || left <= 0.005) continue;
        const target = work.find((i) => i.ref.trim().toLowerCase() === b.ref.trim().toLowerCase() && i.open > 0.005);
        if (target) apply(target, Math.min(target.open, left, Math.abs(b.amount)), true);
      }
      for (const i of work) {
        if (left <= 0.005) break;
        if (i.open <= 0.005 || i.date > s.date) continue;
        apply(i, Math.min(i.open, left), false);
      }
      if (left > 0.005) onAccount += left; // advance / on-account receipt with nothing left to settle
    }
    for (const i of work) if (i.id !== 'opening' && i.net > 0) outcomes.push({ due: addDays(i.date, credit), closedOn: i.closedOn ?? null, amount: i.gross });
    const paidTotal = sum(paid.map((p) => p.amount));
    const avgDaysToPay = paidTotal > 0 ? sum(paid.map((p) => p.days * p.amount)) / paidTotal : null;
    const lateShare = paidTotal > 0 ? sum(paid.filter((p) => p.days > credit).map((p) => p.amount)) / paidTotal : null;
    const recentCut = addDays(to, -90);
    const recent = paid.filter((p) => p.settledOn > recentCut), older = paid.filter((p) => p.settledOn <= recentCut);
    const wavg = (a: typeof paid) => { const t = sum(a.map((p) => p.amount)); return t > 0 ? sum(a.map((p) => p.days * p.amount)) / t : null; };
    const r = wavg(recent), o = wavg(older);
    const trendDays = r != null && o != null && recent.length >= 2 && older.length >= 2 ? r - o : null;

    const openInv = work.filter((i) => i.open > 0.5);
    const outstanding = sum(openInv.map((i) => i.open)) - onAccount;
    const aged = (cut: number) => sum(openInv.filter((i) => daysBetween(i.date, asOf) > cut).map((i) => i.open));
    const overdue = aged(credit), over90 = aged(90);

    // margin
    let net = 0, cost = 0, costed = 0;
    for (const i of periodInv) {
      net += i.net;
      if (i.lines.length) {
        const lineSum = sum(i.lines.map((l) => l.amount));
        for (const l of i.lines) { const uc = unitCost(l.item); if (uc != null) { cost += l.qty * uc; costed += l.amount; } }
        void lineSum;
      }
    }
    const haveItemCost = costed > 0 && net > 0;
    const marginPct = net > 0 ? (haveItemCost ? clamp(1 - cost / costed, -1, 1) : 1 - vcRatio) : null;
    const contribution = marginPct != null ? sales * marginPct : 0;
    const creditDays = avgDaysToPay ?? (outstanding > 0 && sales > 0 ? (outstanding / sales) * daysBetween(from, to) : credit);
    const creditCost = sales * (creditDays / 365) * costOfDebt;
    const reasons: string[] = [];
    let risk: CustomerRow['risk'] = 'low';
    if (outstanding > 0 && over90 / outstanding > 0.25 && over90 > 25000) { risk = 'high'; reasons.push(`${Math.round((over90 / outstanding) * 100)}% of dues are over 90 days`); }
    if (trendDays != null && trendDays > 15 && (avgDaysToPay ?? 0) > credit + 10) { risk = 'high'; reasons.push(`paying ${Math.round(trendDays)} days slower than before`); }
    if (risk !== 'high') {
      if (lateShare != null && lateShare > 0.5) { risk = 'medium'; reasons.push(`${Math.round(lateShare * 100)}% of payments came after the credit period`); }
      if (outstanding > 0 && overdue / outstanding > 0.4) { risk = 'medium'; reasons.push('large part of dues overdue'); }
      if (trendDays != null && trendDays > 7) { risk = 'medium'; reasons.push('payments are getting slower'); }
    }
    const monthly = sales / monthsSpan;
    rows.push({
      name, sales, invoices: periodInv.length, shareOfSales: 0,
      avgDaysToPay: avgDaysToPay == null ? null : round(avgDaysToPay, 1), creditPeriod: credit, lateShare, trendDays: trendDays == null ? null : round(trendDays, 1),
      outstanding, overdue, over90, marginPct, contribution, creditCost, netContribution: contribution - creditCost,
      suggestedCreditLimit: Math.round((monthly * (Math.max(avgDaysToPay ?? 0, credit) / 30) * 1.15) / 1000) * 1000,
      risk, riskReasons: reasons,
      method: byRefValue + fifoValue <= 0.5 ? 'fifo' : fifoValue <= 0.5 ? 'bill-reference' : byRefValue <= 0.5 ? 'fifo' : 'mixed',
      billShare: byRefValue + fifoValue > 0 ? byRefValue / (byRefValue + fifoValue) : 0,
      marginEstimated: !haveItemCost, returns, onAccount,
      openInvoices: openInv.sort((a, b) => daysBetween(b.date, asOf) - daysBetween(a.date, asOf)).slice(0, 25).map((i) => ({ ref: i.ref, date: i.date, open: i.open, daysOld: daysBetween(i.date, asOf), voucherId: i.id })),
      recentReceipts: receipts.slice(-25).reverse()
    });
  }
  const attributed = sum(rows.map((r) => r.sales));
  // concentration is measured against ALL business sales, so cash / unattributed sales dilute it honestly
  const totalSales = Math.max(attributed, opts.businessSales ?? attributed);
  const unattributedSales = Math.max(0, totalSales - attributed);
  for (const r of rows) r.shareOfSales = totalSales > 0 ? r.sales / totalSales : 0;
  rows.sort((a, b) => b.sales - a.sales);
  // evidence is kept for the biggest 50 customers; the rest are reachable through the voucher trace
  rows.forEach((r, i) => { if (i >= 50) { r.openInvoices = []; r.recentReceipts = []; } });
  const top = (n: number) => rows.slice(0, n).reduce((t, r) => t + r.shareOfSales, 0);

  const findings: Finding[] = [];
  const totalOutstanding = sum(rows.map((r) => r.outstanding)), totalOverdue = sum(rows.map((r) => r.overdue));
  const ledgerBalance = sum([...debtors].map((l) => ix.balanceAt(l, asOf)));
  const reconciliation = { computed: totalOutstanding, ledgerBalance, difference: totalOutstanding - ledgerBalance, matched: Math.abs(totalOutstanding - ledgerBalance) < Math.max(1, Math.abs(ledgerBalance) * 0.005) };
  for (const r of rows.filter((x) => x.netContribution < 0 && x.sales > 0).slice(0, 3)) {
    findings.push({ id: `cust-loss-${r.name}`, area: 'customers', severity: 'warning', title: `${r.name} costs you money after credit`, impact: -r.netContribution, detail: `Contribution ${fmtInr(r.contribution)} is less than the financing cost of waiting ${Math.round(r.avgDaysToPay ?? 0)} days for payment (${fmtInr(r.creditCost)}).`, action: 'Review pricing or payment terms for this customer.' });
  }
  for (const r of rows.filter((x) => x.risk === 'high').slice(0, 3)) {
    findings.push({ id: `cust-risk-${r.name}`, area: 'customers', severity: 'critical', title: `${r.name}: bad-debt risk`, impact: r.over90 || r.overdue, detail: r.riskReasons.join('; ') + `. Outstanding ${fmtInr(r.outstanding)}.`, action: `Reassess exposure before extending more credit; an indicative limit is ${fmtInr(r.suggestedCreditLimit)}.` });
  }
  if (top(1) > 0.3) findings.push({ id: 'cust-conc', area: 'customers', severity: top(1) > 0.5 ? 'critical' : 'warning', title: 'Customer concentration', impact: (rows[0]?.sales ?? 0) * 0.25, detail: `${rows[0]?.name} is ${Math.round(top(1) * 100)}% of sales; top 3 are ${Math.round(top(3) * 100)}%.`, action: 'Reduce dependence on one customer: widen the customer base before extending more credit to the largest account.' });
  if (totalOutstanding > 0 && totalOverdue / totalOutstanding > 0.35) findings.push({ id: 'cust-overdue', area: 'customers', severity: 'warning', title: 'A large share of receivables is overdue', impact: totalOverdue, detail: `${fmtInr(totalOverdue)} of ${fmtInr(totalOutstanding)} is past its credit period.`, action: 'Reconsider the payment terms you offer, starting with the customers holding most of the overdue amount.' });
  const slowing = rows.filter((r) => (r.trendDays ?? 0) > 10 && r.sales > totalSales * 0.03).slice(0, 2);
  for (const r of slowing) findings.push({ id: `cust-slow-${r.name}`, area: 'customers', severity: 'warning', title: `${r.name} is paying slower`, impact: r.outstanding, detail: `Average days-to-pay rose by ${Math.round(r.trendDays!)} days over the last quarter.`, action: 'Reconsider payment terms before expanding sales to this customer.' });

  return {
    outcomes, unattributedSales, totalSales, reconciliation,
    rows, concentration: { top1: top(1), top3: top(3), top5: top(5), count: rows.length }, totalOutstanding, totalOverdue, findings,
    note: 'Days-to-pay come from Tally bill references where they exist; receipts without a reference are matched to the oldest open invoice (FIFO) and marked as estimated. Margins use item purchase cost when stock items are recorded, else the business-wide variable-cost ratio.'
  };
}


export interface CollectionBucket { minOverdue: number; n: number; collected: number; p: number | null; low: number | null }
const wilsonLow = (k: number, n: number, z = 1.28) => {
  if (n === 0) return null;
  const p = k / n, d = 1 + (z * z) / n;
  return Math.max(0, (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d);
};
/**
 * Empirical probability that a bill which is already `minOverdue` days past due is eventually paid, from this business's own invoices.
 * `low` is a lower confidence bound (used for the conservative case). Buckets with too few invoices return null: callers must say so.
 */
export function collectionCurve(outcomes: InvoiceOutcome[], asOf: string, minSample = 8): CollectionBucket[] {
  return [0, 30, 60, 90, 180].map((a) => {
    const pool = outcomes.filter((o) => daysBetween(o.due, asOf) >= a && (o.closedOn == null || daysBetween(o.due, o.closedOn) >= a));
    const k = pool.filter((o) => o.closedOn != null).length;
    return { minOverdue: a, n: pool.length, collected: k, p: pool.length >= minSample ? k / pool.length : null, low: pool.length >= minSample ? wilsonLow(k, pool.length) : null };
  });
}
