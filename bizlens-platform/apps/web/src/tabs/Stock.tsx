import type { TabProps } from '../pages/Workspace';
import { Card, Money, Notice, Stat } from '../ui';
import { Chart, COLORS } from '../chart';
import { dateLabel, inr, pct } from '../fmt';
import { Findings } from './common';

export function Stock({ a, c, staff, reload }: TabProps) {
  const s = a.stock;
  if (!s.available) return <Notice>No stock items are tracked in this company, so there is nothing to age.</Notice>;
  const keys = Object.keys(s.buckets);
  return <div className="stack">
    <div className="grid g3"><Stat label="Stock value" value={inr(s.totalValue)} /><Stat label="Not moving" value={inr(s.deadValue)} tone={s.deadShare > 0.15 ? 'bad' : ''} sub={`${pct(s.deadShare, 0)} of stock`} /><Stat label="Items" value={s.rows.length} /></div>
    <Findings items={s.findings} companyId={c.id} staff={staff} onTracked={reload} />
    <Card title="Stock by time since last sale"><Chart height={220} option={{ xAxis: { type: 'category', data: keys, axisLabel: { color: '#667082' } }, series: [{ type: 'bar', data: keys.map((k, i) => ({ value: s.buckets[k], itemStyle: { color: i === 0 ? COLORS.teal : i === 1 ? COLORS.teal2 : i === 2 ? COLORS.amber : COLORS.red } })) }], tooltip: { trigger: 'axis', valueFormatter: (v: number) => inr(v) } }} /></Card>
    <Card title="Item by item"><table><thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Value</th><th>Last sold</th><th className="r">Days since</th><th className="r">Days of stock</th><th>Bucket</th></tr></thead><tbody>
      {s.rows.map((r: any) => <tr key={r.item}><td>{r.item}</td><td className="r">{r.closingQty}</td><td className="r"><Money v={r.closingValue} /></td><td>{dateLabel(r.lastSale)}</td><td className="r">{r.daysSinceSale ?? '—'}</td><td className="r">{r.daysOfStock != null ? Math.round(r.daysOfStock) : '—'}</td><td>{r.bucket}</td></tr>)}
    </tbody></table></Card>
  </div>;
}
