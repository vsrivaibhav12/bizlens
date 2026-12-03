import { BooksIndex } from './books.ts';
import { daysBetween, fmtInr, sum } from './util.ts';
import type { Finding } from './types.ts';

export interface StockRow {
  item: string; closingQty: number; closingValue: number;
  lastSale: string | null; daysSinceSale: number | null;
  bucket: '0-90' | '91-180' | '181-365' | '365+' | 'no sale in period';
  daysOfStock: number | null;
}
export interface StockAnalysis {
  available: boolean;
  rows: StockRow[];
  buckets: Record<StockRow['bucket'], number>;
  totalValue: number; deadValue: number; deadShare: number;
  findings: Finding[];
}

export function analyseStock(ix: BooksIndex, asOf: string): StockAnalysis {
  const { books } = ix;
  const items = books.stock.filter((s) => s.closingValue > 0 || s.closingQty > 0);
  const buckets: StockAnalysis['buckets'] = { '0-90': 0, '91-180': 0, '181-365': 0, '365+': 0, 'no sale in period': 0 };
  if (!items.length) return { available: false, rows: [], buckets, totalValue: 0, deadValue: 0, deadShare: 0, findings: [] };
  const lastSale = new Map<string, string>(), sold = new Map<string, number>();
  for (const v of ix.posted) if (v.baseType === 'sales') for (const l of v.inventory) {
    if (!lastSale.has(l.item) || v.date > lastSale.get(l.item)!) lastSale.set(l.item, v.date);
    sold.set(l.item, (sold.get(l.item) ?? 0) + l.qty);
  }
  const span = Math.max(30, daysBetween(books.from, asOf));
  const rows: StockRow[] = items.map((s) => {
    const ls = lastSale.get(s.name) ?? null;
    const d = ls ? daysBetween(ls, asOf) : null;
    const bucket: StockRow['bucket'] = d == null ? 'no sale in period' : d <= 90 ? '0-90' : d <= 180 ? '91-180' : d <= 365 ? '181-365' : '365+';
    const perDay = (sold.get(s.name) ?? 0) / span;
    buckets[bucket] += s.closingValue;
    return { item: s.name, closingQty: s.closingQty, closingValue: s.closingValue, lastSale: ls, daysSinceSale: d, bucket, daysOfStock: perDay > 0 ? s.closingQty / perDay : null };
  }).sort((a, b) => b.closingValue - a.closingValue);
  const totalValue = sum(rows.map((r) => r.closingValue));
  const deadValue = buckets['181-365'] + buckets['365+'] + buckets['no sale in period'];
  const findings: Finding[] = [];
  if (totalValue > 0 && deadValue / totalValue > 0.1) {
    const worst = rows.filter((r) => r.bucket === '181-365' || r.bucket === '365+' || r.bucket === 'no sale in period').slice(0, 3).map((r) => r.item).join(', ');
    findings.push({ id: 'stock-dead', area: 'stock', severity: deadValue / totalValue > 0.3 ? 'critical' : 'warning', title: `${fmtInr(deadValue)} of stock has not sold in 6+ months`, impact: deadValue * 0.15, detail: `${Math.round((deadValue / totalValue) * 100)}% of stock value. Largest: ${worst}.`, action: 'Liquidate at a discount, return to supplier or stop re-ordering these items.' });
  }
  return { available: true, rows, buckets, totalValue, deadValue, deadShare: totalValue > 0 ? deadValue / totalValue : 0, findings };
}
