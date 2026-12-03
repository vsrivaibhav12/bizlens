import type { TabProps } from '../pages/Workspace';
import { Card, Money, Notice, Stat } from '../ui';
import { Chart, COLORS } from '../chart';
import { inr, inrFull, pct } from '../fmt';
import { Findings } from './common';

export function Products({ a, c, staff, reload }: TabProps) {
  const p = a.products, v = a.pvm;
  if (!p.available) return <Notice>This company’s vouchers carry no stock items, so product margins can’t be worked out. If you do trade in goods, record sales with item details in Tally to unlock this page.</Notice>;
  return <div className="stack">
    <Findings items={p.findings} companyId={c.id} staff={staff} onTracked={reload} />
    {v.available && <Card title="Why did sales change? Price, volume or mix" right={<span className="sub">Recent half vs the half before</span>}>
      <div className="grid g4"><Stat label="Sales then" value={inr(v.revenue0)} /><Stat label="Sales now" value={inr(v.revenue1)} sub={`${v.delta >= 0 ? '+' : ''}${inr(v.delta)}`} tone={v.delta < 0 ? 'bad' : 'good'} /><Stat label="From price changes" value={inr(v.price, { sign: true })} /><Stat label="From volume" value={inr(v.volume, { sign: true })} sub={`Mix ${inr(v.mix, { sign: true })}`} /></div>
      <p style={{ marginTop: 10 }}>{v.explanation}</p>
      {v.unitsMixed && <p className="sub">Some items are sold in different units, so mix is approximate.</p>}
    </Card>}
    <Card title="Item margins"><div className="scroll"><table><thead><tr><th>Item</th><th className="r">Qty sold</th><th className="r">Revenue</th><th className="r">Avg price</th><th className="r">Avg cost</th><th className="r">Gross profit</th><th className="r">Margin</th><th className="r">Price trend</th></tr></thead><tbody>
      {p.rows.map((r: any) => <tr key={r.item}><td>{r.item}</td><td className="r">{r.qtySold.toLocaleString('en-IN')} {r.unit ?? ''}</td><td className="r"><Money v={r.revenue} /></td><td className="r">{inrFull(r.avgPrice)}</td><td className="r">{inrFull(r.avgCost)}</td><td className="r"><Money v={r.grossProfit} /></td><td className={`r ${r.marginPct < 0.1 ? 'neg' : ''}`}>{pct(r.marginPct, 0)}</td><td className={`r ${r.priceTrend < -0.03 ? 'neg' : r.priceTrend > 0.03 ? 'pos' : ''}`}>{pct(r.priceTrend, 1)}</td></tr>)}
    </tbody></table></div>
      <Chart height={220} option={{ xAxis: { type: 'category', data: p.rows.map((r: any) => r.item), axisLabel: { color: '#94a3b8' } }, series: [{ name: 'Gross profit', type: 'bar', data: p.rows.map((r: any) => r.grossProfit), itemStyle: { color: COLORS.teal } }] }} /></Card>
  </div>;
}
