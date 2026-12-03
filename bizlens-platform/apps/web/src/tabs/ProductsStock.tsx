import type { TabProps } from '../pages/Workspace';
import { Chart, COLORS, waterfall } from '../chart';
import { inr, pct } from '../fmt';
import { Est, Fig, How, Page, Panel, Strip, Tag, Empty2 } from '../kit';
import { Notice, useTrace } from '../ui';

const st: Record<string, [string, string]> = { moving: ['good', 'Selling steadily'], slow: ['warn', 'Selling slowly'], 'not-moving': ['bad', 'No sale in 6 months'] };

export function ProductsStock({ a }: TabProps) {
  const p = a.products, s = a.stock, pv = a.pvm, trace = useTrace();
  if (!p.available && !s.available) return <Page title="Products & Stock"><Empty2 title="No product or stock data">Product margins appear when sales vouchers carry stock items, and stock when Tally holds item balances.</Empty2></Page>;
  const costEstimated = p.available && p.rows.some((r: any) => r.avgCost == null);
  const pvmChart = pv.available ? waterfall([
    { name: 'Sales before', value: pv.revenue0, color: COLORS.grey, total: true },
    { name: 'Price', value: pv.price, color: COLORS.other }, { name: 'Volume', value: pv.volume, color: COLORS.var },
    ...(pv.mix != null ? [{ name: 'Mix', value: pv.mix, color: COLORS.tax }] : []),
    { name: 'New products', value: pv.newItems, color: COLORS.profit }, { name: 'Lost products', value: pv.lostItems, color: COLORS.red },
    { name: 'Sales now', value: pv.revenue1, color: COLORS.brand, total: true }]) : null;
  const sb = s.available ? s.status : null;
  return <Page title="Products & Stock" sub="Which products earn their keep, why sales changed, and how much cash is tied up in stock.">
    {s.available && <Strip cols={4}>
      <Fig label="Stock held" value={inr(s.totalValue)} onClick={() => trace.figure('inventory', 'Stock held')} sub="at Tally's closing value" />
      <Fig label="Beyond 90 days of sales" value={inr(s.excessValue)} tone={s.excessValue > s.totalValue * 0.3 ? 'warn' : ''} sub="could be released as cash" />
      <Fig label="Not sold in 6 months" value={inr(s.notMovingValue)} tone={s.notMovingValue > 0 ? 'warn' : ''} sub={`${pct(s.deadShare, 0)} of stock value`} />
      <Fig label="Selling steadily" value={sb ? `${sb.moving.count} items` : '—'} sub={sb ? `${inr(sb.moving.value)} of stock` : undefined} />
    </Strip>}
    {pv.available && <Panel title="Why did sales change?" sub={pv.explanation}>
      <Chart height={280} option={pvmChart} label="Sales change split into price, volume, mix and product changes" />
      {pv.unitsMixed && <Notice>Products use different units, so the split between volume and mix is approximate.</Notice>}
      <How><p>Price effect: the change in average selling price × units sold now. Volume effect: the change in units × the earlier price. Mix: the shift towards higher or lower priced products. New and lost products are shown separately.</p></How>
    </Panel>}
    {p.available && <Panel flush title="Products" sub="Click a product to see its sales vouchers." right={costEstimated ? <Est title="Some products have no recorded purchase cost">Some costs estimated</Est> : undefined}>
      <div className="scroll"><table className="dt"><thead><tr><th>Product</th><th className="r">Sales</th><th className="r">Share</th><th className="r">Avg price</th><th className="r">Avg cost</th><th className="r">Margin</th><th>Price trend</th></tr></thead><tbody>
        {p.rows.slice(0, 40).map((r: any) => <tr key={r.item} onClick={() => trace.item(r.item)}>
          <td className="nm">{r.item}<span className="sm">{r.qtySold.toLocaleString('en-IN')} {r.unit ?? 'units'} sold</span></td>
          <td className="r">{inr(r.revenue)}</td><td className="r">{pct(r.share, 1)}</td><td className="r">{inr(r.avgPrice)}</td>
          <td className="r">{r.avgCost != null ? inr(r.avgCost) : <Est>No cost</Est>}</td><td className="r">{r.marginPct != null ? <b className={r.marginPct < 0.1 ? 'neg' : ''}>{pct(r.marginPct, 0)}</b> : '—'}</td>
          <td>{r.priceTrend != null ? <Tag tone={r.priceTrend < -0.05 ? 'bad' : r.priceTrend > 0.05 ? 'good' : ''}>{r.priceTrend > 0 ? '+' : ''}{(r.priceTrend * 100).toFixed(1)}%</Tag> : <span className="muted small">—</span>}</td></tr>)}
      </tbody></table></div>
    </Panel>}
    {p.findings.length > 0 && <Panel title="Worth a closer look"><div className="attn">{p.findings.slice(0, 5).map((f: any) => <div key={f.id}><span className={`bar2 ${f.severity}`} /><div><h3>{f.title}</h3><p>{f.detail}</p>{f.action && <p className="do">{f.action}</p>}</div></div>)}</div></Panel>}
    {s.available && <Panel flush title="Stock by how it sells" sub={s.note}>
      <div className="scroll"><table className="dt"><thead><tr><th>Item</th><th className="r">Value</th><th className="r">Days of stock</th><th>Last sale</th><th>Status</th><th className="r">Beyond 90 days</th></tr></thead><tbody>
        {[...s.rows].sort((x: any, y: any) => y.closingValue - x.closingValue).slice(0, 40).map((r: any) => <tr key={r.item} onClick={() => trace.item(r.item)}>
          <td className="nm">{r.item}</td><td className="r">{inr(r.closingValue)}</td><td className="r">{r.daysOfStock != null ? `${Math.round(r.daysOfStock)} d` : '—'}</td>
          <td>{r.daysSinceSale != null ? `${r.daysSinceSale} d ago` : 'Never sold'}</td><td><Tag tone={st[r.status][0]}>{st[r.status][1]}</Tag></td><td className="r">{r.excessValue > 0 ? inr(r.excessValue) : '—'}</td></tr>)}
      </tbody></table></div>
    </Panel>}
  </Page>;
}
