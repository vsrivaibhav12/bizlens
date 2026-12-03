import { BooksIndex } from './books.ts';
import { monthlyPL } from './pl.ts';
import { addDays, daysBetween, fmtInr, mean, monthOf, std, sum } from './util.ts';
import type { Finding } from './types.ts';

const LEAK_NAMES = /freight|carriage|wastage|scrap|damage|loss|penalt|fine|late fee|rebate|bad debt|write.?off/i;

/** Detect money quietly leaking out: supplier rate creep, growing discounts, duplicate bills, odd journals, costs outpacing sales. */
export function findLeakage(ix: BooksIndex, from: string, to: string): Finding[] {
  const out: Finding[] = [];
  const mp = monthlyPL(ix, from, to);
  const n = mp.months.length;

  // 1 — supplier rate creep, per supplier + item
  const series = new Map<string, { date: string; rate: number; qty: number }[]>();
  for (const v of ix.posted) {
    if (v.baseType !== 'purchase' || !v.party || v.date < from || v.date > to) continue;
    for (const l of v.inventory) {
      if (l.qty <= 0 || l.amount <= 0) continue;
      const k = `${v.party}||${l.item}`;
      (series.get(k) ?? series.set(k, []).get(k)!).push({ date: v.date, rate: l.amount / l.qty, qty: l.qty });
    }
  }
  for (const [k, pts] of series) {
    if (pts.length < 6) continue;
    pts.sort((a, b) => (a.date < b.date ? -1 : 1));
    const t = Math.max(2, Math.floor(pts.length / 3));
    const first = mean(pts.slice(0, t).map((p) => p.rate)), last = mean(pts.slice(-t).map((p) => p.rate));
    const rise = first > 0 ? (last - first) / first : 0;
    if (rise > 0.05) {
      const qty = sum(pts.slice(-t).map((p) => p.qty));
      const [supplier, item] = k.split('||');
      const span = Math.max(30, daysBetween(pts[0].date, pts[pts.length - 1].date));
      const annual = (last - first) * (qty / Math.max(30, daysBetween(pts[pts.length - t].date, pts[pts.length - 1].date) || 30)) * 365;
      void span;
      out.push({ id: `leak-rate-${k}`, area: 'leakage', severity: rise > 0.12 ? 'critical' : 'warning', title: `${supplier} raised the rate of ${item} by ${(rise * 100).toFixed(1)}%`, impact: Math.max(0, annual), detail: `Average purchase rate moved from ${fmtInr(first)} to ${fmtInr(last)} per unit across ${pts.length} purchases.`, action: 'Renegotiate or get a competing quote.', evidence: { supplier, item, first, last } });
    }
  }

  // 2 — discounts / freight / wastage trending up as % of sales
  const salesTotal = sum(mp.sales);
  for (const [ledger, arr] of Object.entries(mp.byLedger)) {
    if (!LEAK_NAMES.test(ledger) && !/discount allowed/i.test(ledger)) continue;
    if (n < 6) continue;
    const t = Math.max(2, Math.floor(n / 3));
    const ratio = (rng: number[], s: number[]) => (sum(s) > 0 ? sum(rng) / sum(s) : 0);
    const r0 = ratio(arr.slice(0, t), mp.sales.slice(0, t)), r1 = ratio(arr.slice(-t), mp.sales.slice(-t));
    const total = sum(arr);
    if (total > salesTotal * 0.003 && r1 > r0 * 1.25 && r1 - r0 > 0.002) {
      out.push({ id: `leak-ratio-${ledger}`, area: 'leakage', severity: 'warning', title: `${ledger} is growing faster than sales`, impact: (r1 - r0) * salesTotal * (12 / n), detail: `Was ${(r0 * 100).toFixed(2)}% of sales, now ${(r1 * 100).toFixed(2)}%.`, action: 'Find what changed: approvals, policy, or a specific customer/route.' });
    }
  }
  // 2b — any expense ledger outpacing sales materially
  if (n >= 6 && salesTotal > 0) {
    const t = Math.max(2, Math.floor(n / 3));
    const salesGrowth = mean(mp.sales.slice(-t)) / Math.max(1, mean(mp.sales.slice(0, t))) - 1;
    for (const [ledger, arr] of Object.entries(mp.byLedger)) {
      const k = ix.kindOf(ledger);
      if (k !== 'indirect_exp' && k !== 'direct_exp') continue;
      if (LEAK_NAMES.test(ledger)) continue;
      const a0 = mean(arr.slice(0, t)), a1 = mean(arr.slice(-t));
      if (a0 <= 0 || sum(arr) < salesTotal * 0.01) continue;
      const g = a1 / a0 - 1;
      if (g > salesGrowth + 0.25 && g > 0.3) {
        out.push({ id: `leak-outpace-${ledger}`, area: 'leakage', severity: 'warning', title: `${ledger} up ${(g * 100).toFixed(0)}% while sales moved ${(salesGrowth * 100).toFixed(0)}%`, impact: (a1 - a0 * (1 + Math.max(0, salesGrowth))) * 12, detail: `Monthly spend went from ${fmtInr(a0)} to ${fmtInr(a1)}.`, action: 'Ask the owner of this cost to explain the step-up.' });
      }
    }
  }

  // 3 — possible duplicate supplier bills
  const seen = new Map<string, { date: string; id: string; number: string }>();
  const dupes: { party: string; amount: number; a: string; b: string }[] = [];
  const bills = ix.posted.filter((v) => v.baseType === 'purchase' && v.party && v.date >= from && v.date <= to).sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const v of bills) {
    const amt = Math.abs(sum(v.entries.filter((e) => e.ledger === v.party).map((e) => e.amount)));
    if (amt < 1000) continue;
    const key = `${v.party}|${Math.round(amt)}`;
    const prev = seen.get(key);
    if (prev && daysBetween(prev.date, v.date) <= 30) dupes.push({ party: v.party!, amount: amt, a: prev.number, b: v.number });
    seen.set(key, { date: v.date, id: v.id, number: v.number });
  }
  if (dupes.length) {
    out.push({ id: 'leak-duplicates', area: 'leakage', severity: 'warning', title: `${dupes.length} possible duplicate supplier bill${dupes.length > 1 ? 's' : ''}`, impact: sum(dupes.map((d) => d.amount)), detail: dupes.slice(0, 4).map((d) => `${d.party}: ${fmtInr(d.amount)} (bills ${d.a} & ${d.b})`).join('; '), action: 'Check each pair against the supplier statements before paying.', evidence: { pairs: dupes.slice(0, 20) } });
  }

  // 4 — unusual journals into expenses: round amounts, month-end, outliers
  const odd: { v: string; date: string; amount: number; why: string; ledger: string }[] = [];
  const spendStats = new Map<string, { m: number; s: number }>();
  for (const [ledger, arr] of Object.entries(mp.byLedger)) spendStats.set(ledger, { m: mean(arr), s: std(arr) });
  for (const v of ix.posted) {
    if (v.baseType !== 'journal' || v.date < from || v.date > to) continue;
    for (const e of v.entries) {
      const k = ix.kindOf(e.ledger);
      if (!(k === 'indirect_exp' || k === 'direct_exp') || e.amount <= 0) continue;
      const round = e.amount >= 50000 && e.amount % 10000 === 0;
      const monthEnd = v.date.slice(8) >= '28' && e.amount >= 50000;
      const st = spendStats.get(e.ledger);
      const outlier = st && st.s > 0 && e.amount > st.m + 3 * st.s && e.amount > 50000;
      if (round || outlier) odd.push({ v: v.number, date: v.date, amount: e.amount, ledger: e.ledger, why: outlier ? 'far above this ledger\'s normal month' : monthEnd ? 'round amount at month-end' : 'round-figure journal' });
    }
  }
  if (odd.length) {
    odd.sort((a, b) => b.amount - a.amount);
    out.push({ id: 'leak-journals', area: 'leakage', severity: 'info', title: `${odd.length} unusual journal entr${odd.length > 1 ? 'ies' : 'y'} into expenses`, impact: sum(odd.slice(0, 5).map((o) => o.amount)) * 0.1, detail: odd.slice(0, 4).map((o) => `${o.date} ${o.ledger} ${fmtInr(o.amount)} — ${o.why}`).join('; '), action: 'Ask for supporting documents for these journals.', evidence: { entries: odd.slice(0, 30) } });
  }

  return out.sort((a, b) => b.impact - a.impact);
}

export { addDays, monthOf };
