import { BooksIndex } from './books.ts';
import { fmtInr, monthOf, monthRange, sum } from './util.ts';
import type { Finding } from './types.ts';

export interface ProductRow {
  item: string; unit: string | null;
  qtySold: number; revenue: number; avgPrice: number;
  avgCost: number | null; grossProfit: number | null; marginPct: number | null;
  qtyBought: number; share: number;
  priceTrend: number | null; // % change first-third vs last-third of the window
}

export interface ProductAnalysis {
  available: boolean;
  rows: ProductRow[];
  findings: Finding[];
}

const sign = (t: string) => (t === 'creditnote' ? -1 : 1);

function itemFacts(ix: BooksIndex, from: string, to: string) {
  const sold = new Map<string, { q: number; r: number; unit: string | null; byMonth: Map<string, { q: number; r: number }> }>();
  const bought = new Map<string, { q: number; v: number }>();
  for (const v of ix.posted) {
    if (v.date < from || v.date > to) continue;
    if (v.baseType === 'sales' || v.baseType === 'creditnote') {
      for (const l of v.inventory) {
        const s = sold.get(l.item) ?? { q: 0, r: 0, unit: l.unit ?? null, byMonth: new Map() };
        const k = sign(v.baseType);
        s.q += k * l.qty; s.r += k * l.amount;
        const m = s.byMonth.get(monthOf(v.date)) ?? { q: 0, r: 0 };
        m.q += k * l.qty; m.r += k * l.amount; s.byMonth.set(monthOf(v.date), m);
        sold.set(l.item, s);
      }
    } else if (v.baseType === 'purchase') {
      for (const l of v.inventory) {
        const b = bought.get(l.item) ?? { q: 0, v: 0 };
        b.q += l.qty; b.v += l.amount; bought.set(l.item, b);
      }
    }
  }
  return { sold, bought };
}

export function analyseProducts(ix: BooksIndex, from: string, to: string): ProductAnalysis {
  const { sold, bought } = itemFacts(ix, from, to);
  if (!sold.size) return { available: false, rows: [], findings: [] };
  const total = sum([...sold.values()].map((s) => s.r));
  const months = monthRange(monthOf(from), monthOf(to));
  const rows: ProductRow[] = [];
  for (const [item, s] of sold) {
    const b = bought.get(item);
    const avgCost = b && b.q > 0 ? b.v / b.q : null;
    const gp = avgCost != null ? s.r - s.q * avgCost : null;
    const third = Math.max(1, Math.floor(months.length / 3));
    const early = months.slice(0, third), late = months.slice(-third);
    const price = (ms: string[]) => { let q = 0, r = 0; for (const m of ms) { const x = s.byMonth.get(m); if (x) { q += x.q; r += x.r; } } return q > 0 ? r / q : null; };
    const pe = price(early), pl = price(late);
    rows.push({
      item, unit: s.unit, qtySold: s.q, revenue: s.r, avgPrice: s.q > 0 ? s.r / s.q : 0, avgCost, grossProfit: gp,
      marginPct: gp != null && s.r > 0 ? gp / s.r : null, qtyBought: b?.q ?? 0, share: total > 0 ? s.r / total : 0,
      priceTrend: pe && pl && months.length >= 4 ? (pl - pe) / pe : null
    });
  }
  rows.sort((a, b) => b.revenue - a.revenue);
  const findings: Finding[] = [];
  for (const r of rows.filter((x) => x.marginPct != null && x.marginPct < 0.05 && x.revenue > total * 0.03).slice(0, 3)) {
    findings.push({ id: `prod-thin-${r.item}`, area: 'products', severity: r.marginPct! < 0 ? 'critical' : 'warning', title: `${r.item} sells at a thin or negative margin`, impact: Math.abs(r.grossProfit ?? 0) + r.revenue * 0.03, detail: `Average price ${fmtInr(r.avgPrice)} vs average cost ${fmtInr(r.avgCost ?? 0)} per unit (${((r.marginPct ?? 0) * 100).toFixed(1)}% margin).`, action: 'Review price list or purchase rate for this item.' });
  }
  for (const r of rows.filter((x) => (x.priceTrend ?? 0) < -0.05 && x.revenue > total * 0.03).slice(0, 2)) {
    findings.push({ id: `prod-price-${r.item}`, area: 'products', severity: 'warning', title: `${r.item}: selling price is eroding`, impact: r.revenue * Math.abs(r.priceTrend!), detail: `Realised price is ${(Math.abs(r.priceTrend!) * 100).toFixed(1)}% lower than at the start of the period.`, action: 'Check discounts being given and re-issue the price list.' });
  }
  return { available: true, rows, findings };
}

export interface PVM {
  available: boolean;
  revenue0: number; revenue1: number; delta: number;
  price: number; volume: number; mix: number | null; newItems: number; lostItems: number;
  items: { item: string; price: number; volume: number; revenue0: number; revenue1: number }[];
  explanation: string;
  unitsMixed: boolean;
}

/** Why did sales change between two periods: price, volume, mix and new/lost products. */
export function priceVolumeMix(ix: BooksIndex, p0: { from: string; to: string }, p1: { from: string; to: string }): PVM {
  const a = itemFacts(ix, p0.from, p0.to).sold, b = itemFacts(ix, p1.from, p1.to).sold;
  if (!a.size && !b.size) return { available: false, revenue0: 0, revenue1: 0, delta: 0, price: 0, volume: 0, mix: null, newItems: 0, lostItems: 0, items: [], explanation: 'No stock-item (quantity) data on sales vouchers, so price/volume cannot be separated.', unitsMixed: false };
  const common = [...a.keys()].filter((k) => b.has(k));
  const R0 = sum([...a.values()].map((x) => x.r)), R1 = sum([...b.values()].map((x) => x.r));
  const newItems = sum([...b.entries()].filter(([k]) => !a.has(k)).map(([, x]) => x.r));
  const lostItems = sum([...a.entries()].filter(([k]) => !b.has(k)).map(([, x]) => x.r));
  const units = new Set([...a.values(), ...b.values()].map((x) => x.unit ?? ''));
  const unitsMixed = units.size > 1;
  const Q0 = sum(common.map((k) => a.get(k)!.q)), Q1 = sum(common.map((k) => b.get(k)!.q));
  let price = 0, volume = 0, mix: number | null = 0;
  const items = common.map((k) => {
    const x = a.get(k)!, y = b.get(k)!;
    const p0 = x.q ? x.r / x.q : 0, p1 = y.q ? y.r / y.q : 0;
    const pe = (p1 - p0) * y.q;
    price += pe;
    let ve: number;
    if (!unitsMixed && Q0 > 0) {
      const expectedQ = Q1 * (x.q / Q0);
      ve = (expectedQ - x.q) * p0; // volume at constant mix
      mix! += (y.q - expectedQ) * p0;
    } else { ve = (y.q - x.q) * p0; }
    volume += ve;
    return { item: k, price: pe, volume: ve, revenue0: x.r, revenue1: y.r };
  });
  if (unitsMixed) mix = null;
  const delta = R1 - R0;
  const parts = [
    `Revenue moved ${fmtInr(delta)}.`,
    `Price: ${fmtInr(price)}, volume: ${fmtInr(volume)}${mix != null ? `, mix: ${fmtInr(mix)}` : ''}${newItems ? `, new products: ${fmtInr(newItems)}` : ''}${lostItems ? `, lost products: ${fmtInr(-lostItems)}` : ''}.`
  ];
  return { available: true, revenue0: R0, revenue1: R1, delta, price, volume, mix, newItems, lostItems: -lostItems, items: items.sort((x, y) => Math.abs(y.price + y.volume) - Math.abs(x.price + x.volume)), explanation: parts.join(' '), unitsMixed };
}
