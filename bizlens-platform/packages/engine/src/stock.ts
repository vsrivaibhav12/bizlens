import { BooksIndex } from './books.ts';
import { addDays, daysBetween, fmtInr, sum } from './util.ts';
import type { Finding } from './types.ts';

export interface StockRow {
  item: string; closingQty: number; closingValue: number;
  lastSale: string | null; daysSinceSale: number | null;
  bucket: '0-90' | '91-180' | '181-365' | '365+' | 'no sale in period';
  daysOfStock: number | null;
  /** by current sales rate (last 90 days). "Not moving" means no sale in 180 days: not "old", since purchase dates are unknown. */
  status: 'moving' | 'slow' | 'not-moving';
  /** value above 90 days of cover at the current sales rate */
  excessValue: number;
  soldRecent: number;
}
export interface StockAnalysis {
  available: boolean;
  rows: StockRow[];
  buckets: Record<StockRow['bucket'], number>;
  totalValue: number; deadValue: number; deadShare: number;
  status: Record<StockRow['status'], { count: number; value: number }>;
  /** cash potentially released by holding ~90 days of cover on items that still sell */
  excessValue: number; notMovingValue: number;
  /** why "old stock" is not claimed */
  note: string;
  findings: Finding[];
}

export function analyseStock(ix: BooksIndex, asOf: string): StockAnalysis {
  const { books } = ix;
  const items = books.stock.filter((s) => s.closingValue > 0 || s.closingQty > 0);
  const buckets: StockAnalysis['buckets'] = { '0-90': 0, '91-180': 0, '181-365': 0, '365+': 0, 'no sale in period': 0 };
  if (!items.length) return { available: false, rows: [], buckets, totalValue: 0, deadValue: 0, deadShare: 0, status: { moving: { count: 0, value: 0 }, slow: { count: 0, value: 0 }, 'not-moving': { count: 0, value: 0 } }, excessValue: 0, notMovingValue: 0, note: '', findings: [] };
  const lastSale = new Map<string, string>(), sold = new Map<string, number>(), soldRecent = new Map<string, number>();
  const recentFrom = addDays(asOf, -90);
  for (const v of ix.posted) if (v.baseType === 'sales') for (const l of v.inventory) {
    if (!lastSale.has(l.item) || v.date > lastSale.get(l.item)!) lastSale.set(l.item, v.date);
    sold.set(l.item, (sold.get(l.item) ?? 0) + l.qty);
    if (v.date > recentFrom) soldRecent.set(l.item, (soldRecent.get(l.item) ?? 0) + l.qty);
  }
  const span = Math.max(30, daysBetween(books.from, asOf));
  const rows: StockRow[] = items.map((s) => {
    const ls = lastSale.get(s.name) ?? null;
    const d = ls ? daysBetween(ls, asOf) : null;
    const bucket: StockRow['bucket'] = d == null ? 'no sale in period' : d <= 90 ? '0-90' : d <= 180 ? '91-180' : d <= 365 ? '181-365' : '365+';
    const perDay = (sold.get(s.name) ?? 0) / span;
    const recentQty = soldRecent.get(s.name) ?? 0;
    const rate = Math.min(span, 90) > 0 ? recentQty / Math.min(span, 90) : 0;
    const cover = rate > 0 ? s.closingQty / rate : null;
    const status: StockRow['status'] = d == null || d > 180 ? 'not-moving' : cover != null && cover <= 90 ? 'moving' : 'slow';
    const excessValue = status !== 'not-moving' && cover != null && cover > 90 && s.closingQty > 0 ? s.closingValue * (1 - 90 / cover) : 0;
    buckets[bucket] += s.closingValue;
    return { item: s.name, closingQty: s.closingQty, closingValue: s.closingValue, lastSale: ls, daysSinceSale: d, bucket, daysOfStock: perDay > 0 ? s.closingQty / perDay : null, status, excessValue, soldRecent: recentQty };
  }).sort((a, b) => b.closingValue - a.closingValue);
  const totalValue = sum(rows.map((r) => r.closingValue));
  const deadValue = buckets['181-365'] + buckets['365+'] + buckets['no sale in period'];
  const statusTot: StockAnalysis['status'] = { moving: { count: 0, value: 0 }, slow: { count: 0, value: 0 }, 'not-moving': { count: 0, value: 0 } };
  for (const r of rows) { statusTot[r.status].count++; statusTot[r.status].value += r.closingValue; }
  const excessValue = sum(rows.map((r) => r.excessValue)), notMovingValue = statusTot['not-moving'].value;
  const findings: Finding[] = [];
  if (totalValue > 0 && deadValue / totalValue > 0.1) {
    const worst = rows.filter((r) => r.bucket === '181-365' || r.bucket === '365+' || r.bucket === 'no sale in period').slice(0, 3).map((r) => r.item).join(', ');
    findings.push({ id: 'stock-dead', area: 'stock', severity: deadValue / totalValue > 0.3 ? 'critical' : 'warning', title: `${fmtInr(deadValue)} of stock has not sold in 6+ months`, impact: deadValue * 0.15, detail: `${Math.round((deadValue / totalValue) * 100)}% of stock value. Largest: ${worst}.`, action: 'Review whether to stop re-ordering these items or clear them at a discount.' });
  }
  if (excessValue > Math.max(25000, totalValue * 0.1)) findings.push({ id: 'stock-excess', area: 'stock', severity: 'info', title: `${fmtInr(excessValue)} of cash could be released from stock`, impact: excessValue, detail: 'This is stock beyond about 90 days of cover at the current sales rate, on items that are still selling.', action: 'Review re-order levels for the items with the most cover.' });
  return { available: true, rows, buckets, totalValue, deadValue, deadShare: totalValue > 0 ? deadValue / totalValue : 0, status: statusTot, excessValue, notMovingValue, note: 'Movement is judged from the current sales rate. Tally gives no purchase or batch dates here, so stock is never called “old”, only “not moving”.', findings };
}
