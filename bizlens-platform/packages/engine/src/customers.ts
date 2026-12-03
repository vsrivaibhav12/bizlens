import { BooksIndex } from './books.ts';
import { addDays, clamp, daysBetween, fmtInr, mean, round, sum } from './util.ts';
import type { Finding, InventoryLine } from './types.ts';

interface Invoice { id: string; date: string; ref: string; gross: number; net: number; open: number; lines: InventoryLine[] }
interface Settlement { date: string; amount: number }

export interface CustomerRow {
  name: string;
  sales: number; invoices: number; shareOfSales: number;
  avgDaysToPay: number | null; creditPeriod: number; lateShare: number | null; trendDays: number | null;
  outstanding: number; overdue: number; over90: number;
  marginPct: number | null; contribution: number; creditCost: number; netContribution: number;
  suggestedCreditLimit: number;
  risk: 'low' | 'medium' | 'high'; riskReasons: string[];
  method: 'bill-reference' | 'fifo';
}

export interface CustomerAnalysis {
  rows: CustomerRow[];
  concentration: { top1: number; top3: number; top5: number };
  totalOutstanding: number; totalOverdue: number;
  findings: Finding[];
  note: string;
}

export function analyseCustomers(ix: BooksIndex, from: string, to: string, opts: { variableCostRatio?: number; costOfDebt?: number; defaultCreditDays?: number } = {}): CustomerAnalysis {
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
      const slot = get(e.ledger);
      if (e.amount > 0 && (v.baseType === 'sales' || v.baseType === 'journal' || v.baseType === 'debitnote' || v.baseType === 'other')) {
        const gross = e.amount;
        const sharePartyLines = v.entries.filter((x) => debtors.has(x.ledger) && x.amount > 0).length;
        slot.inv.push({ id: v.id, date: v.date, ref: v.number, gross, net: v.baseType === 'sales' ? Math.max(0, salesNet) / sharePartyLines : 0, open: gross, lines: v.baseType === 'sales' ? v.inventory : [] });
      } else if (e.amount < 0) slot.set.push({ date: v.date, amount: -e.amount });
      else if (e.amount > 0) { /* debit on receipt (refund) — ignore */ }
    }
  }

  const rows: CustomerRow[] = [];
  const asOf = books.asOf;
  const monthsSpan = Math.max(1, daysBetween(from, to) / 30);
  for (const [name, { inv, set }] of per) {
    const periodInv = inv.filter((i) => i.date >= from && i.date <= to);
    const sales = sum(periodInv.map((i) => i.net));
    if (sales <= 0 && !inv.some((i) => i.open > 0)) continue;
    inv.sort((a, b) => (a.date < b.date ? -1 : 1));
    set.sort((a, b) => (a.date < b.date ? -1 : 1));
    // FIFO settlement
    const paid: { days: number; amount: number; settledOn: string; credit: number; invDate: string }[] = [];
    const work = inv.map((i) => ({ ...i }));
    const ledgerDef = books.ledgers.find((l) => l.name === name);
    const credit = ledgerDef?.creditPeriodDays ?? books.pendingBills.find((b) => b.ledger === name)?.creditPeriodDays ?? defaultCredit;
    for (const s of set) {
      let left = s.amount;
      for (const i of work) {
        if (left <= 0.005) break;
        if (i.open <= 0.005 || i.date > s.date) continue;
        const take = Math.min(i.open, left);
        i.open -= take; left -= take;
        paid.push({ days: daysBetween(i.date, s.date), amount: take, settledOn: s.date, credit, invDate: i.date });
      }
    }
    const paidTotal = sum(paid.map((p) => p.amount));
    const avgDaysToPay = paidTotal > 0 ? sum(paid.map((p) => p.days * p.amount)) / paidTotal : null;
    const lateShare = paidTotal > 0 ? sum(paid.filter((p) => p.days > credit).map((p) => p.amount)) / paidTotal : null;
    const recentCut = addDays(to, -90);
    const recent = paid.filter((p) => p.settledOn > recentCut), older = paid.filter((p) => p.settledOn <= recentCut);
    const wavg = (a: typeof paid) => { const t = sum(a.map((p) => p.amount)); return t > 0 ? sum(a.map((p) => p.days * p.amount)) / t : null; };
    const r = wavg(recent), o = wavg(older);
    const trendDays = r != null && o != null && recent.length >= 2 && older.length >= 2 ? r - o : null;

    const openInv = work.filter((i) => i.open > 0.5);
    const outstanding = sum(openInv.map((i) => i.open));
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
    const contribution = marginPct != null ? net * marginPct : 0;
    const creditDays = avgDaysToPay ?? (outstanding > 0 && sales > 0 ? (outstanding / sales) * daysBetween(from, to) : credit);
    const creditCost = net * (creditDays / 365) * costOfDebt;
    const reasons: string[] = [];
    let risk: CustomerRow['risk'] = 'low';
    if (outstanding > 0 && over90 / outstanding > 0.25 && over90 > 25000) { risk = 'high'; reasons.push(`${Math.round((over90 / outstanding) * 100)}% of dues are over 90 days`); }
    if (trendDays != null && trendDays > 15 && (avgDaysToPay ?? 0) > credit + 10) { risk = 'high'; reasons.push(`paying ${Math.round(trendDays)} days slower than before`); }
    if (risk !== 'high') {
      if (lateShare != null && lateShare > 0.5) { risk = 'medium'; reasons.push(`${Math.round(lateShare * 100)}% of payments came after the credit period`); }
      if (outstanding > 0 && overdue / outstanding > 0.4) { risk = 'medium'; reasons.push('large part of dues overdue'); }
      if (trendDays != null && trendDays > 7) { risk = 'medium'; reasons.push('payments are getting slower'); }
    }
    const monthly = net / monthsSpan;
    rows.push({
      name, sales: net, invoices: periodInv.length, shareOfSales: 0,
      avgDaysToPay: avgDaysToPay == null ? null : round(avgDaysToPay, 1), creditPeriod: credit, lateShare, trendDays: trendDays == null ? null : round(trendDays, 1),
      outstanding, overdue, over90, marginPct, contribution, creditCost, netContribution: contribution - creditCost,
      suggestedCreditLimit: Math.round((monthly * (Math.max(avgDaysToPay ?? 0, credit) / 30) * 1.15) / 1000) * 1000,
      risk, riskReasons: reasons, method: 'fifo'
    });
  }
  const totalSales = sum(rows.map((r) => r.sales));
  for (const r of rows) r.shareOfSales = totalSales > 0 ? r.sales / totalSales : 0;
  rows.sort((a, b) => b.sales - a.sales);
  const top = (n: number) => rows.slice(0, n).reduce((t, r) => t + r.shareOfSales, 0);

  const findings: Finding[] = [];
  const totalOutstanding = sum(rows.map((r) => r.outstanding)), totalOverdue = sum(rows.map((r) => r.overdue));
  for (const r of rows.filter((x) => x.netContribution < 0 && x.sales > 0).slice(0, 3)) {
    findings.push({ id: `cust-loss-${r.name}`, area: 'customers', severity: 'warning', title: `${r.name} costs you money after credit`, impact: -r.netContribution, detail: `Contribution ${fmtInr(r.contribution)} is less than the financing cost of waiting ${Math.round(r.avgDaysToPay ?? 0)} days for payment (${fmtInr(r.creditCost)}).`, action: 'Tighten terms, add an early-payment discount, or reprice.' });
  }
  for (const r of rows.filter((x) => x.risk === 'high').slice(0, 3)) {
    findings.push({ id: `cust-risk-${r.name}`, area: 'customers', severity: 'critical', title: `${r.name}: bad-debt risk`, impact: r.over90 || r.overdue, detail: r.riskReasons.join('; ') + `. Outstanding ${fmtInr(r.outstanding)}.`, action: `Hold fresh credit above ${fmtInr(r.suggestedCreditLimit)} and escalate collection.` });
  }
  if (top(1) > 0.3) findings.push({ id: 'cust-conc', area: 'customers', severity: top(1) > 0.5 ? 'critical' : 'warning', title: 'Customer concentration', impact: (rows[0]?.sales ?? 0) * 0.25, detail: `${rows[0]?.name} is ${Math.round(top(1) * 100)}% of sales; top 3 are ${Math.round(top(3) * 100)}%.`, action: 'Develop 3–5 new accounts; avoid extending more credit to the top customer.' });
  if (totalOutstanding > 0 && totalOverdue / totalOutstanding > 0.35) findings.push({ id: 'cust-overdue', area: 'customers', severity: 'warning', title: 'A large share of receivables is overdue', impact: totalOverdue, detail: `${fmtInr(totalOverdue)} of ${fmtInr(totalOutstanding)} is past its credit period.`, action: 'Run a weekly collection call list ordered by overdue amount.' });
  const slowing = rows.filter((r) => (r.trendDays ?? 0) > 10 && r.sales > totalSales * 0.03).slice(0, 2);
  for (const r of slowing) findings.push({ id: `cust-slow-${r.name}`, area: 'customers', severity: 'warning', title: `${r.name} is paying slower`, impact: r.outstanding, detail: `Average days-to-pay rose by ${Math.round(r.trendDays!)} days over the last quarter.`, action: 'Call before the next dispatch.' });

  return {
    rows, concentration: { top1: top(1), top3: top(3), top5: top(5) }, totalOutstanding, totalOverdue, findings,
    note: 'Days-to-pay come from matching receipts to the oldest open invoices (FIFO). Margins use item purchase cost when stock items are recorded, else the business-wide variable-cost ratio.'
  };
}

export const meanOf = mean;
