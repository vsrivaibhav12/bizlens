import type { TabProps } from '../pages/Workspace';
import { Pie } from '../chart';
import { inr, pct } from '../fmt';
import { Est, Fig, Panel, QuestionPage, Skeleton, Strip, Tag } from '../kit';
import { useTrace } from '../ui';

export function ProductsStock({ a, story }: TabProps) {
  const p = a.products, st = a.stock, trace = useTrace();
  const s = story?.products;
  if (!s) return <Skeleton h={320} />;
  const costEstimated = p.available && p.rows.some((r: any) => r.avgCost == null);
  const stuck = st.available ? [...st.rows].filter((r: any) => r.status === 'not-moving').sort((x: any, y: any) => y.closingValue - x.closingValue).slice(0, 15) : [];
  return <QuestionPage s={s}
    figures={st.available ? <Strip cols={2} className="lead-first">
      <Fig label="Stock held" value={inr(st.totalValue)} onClick={() => trace.figure('inventory', 'Stock held')} sub="at Tally's closing value" />
      <Fig label="Not sold in 6 months" value={inr(st.notMovingValue)} tone={st.notMovingValue > 0 ? 'warn' : ''} sub={`${pct(st.deadShare, 0)} of stock value`} />
      <Fig label="Beyond 90 days of sales" value={inr(st.excessValue)} tone={st.excessValue > st.totalValue * 0.3 ? 'warn' : ''} sub="could be released as cash" />
    </Strip> : undefined}
    chart={s.pie ? <Pie title={s.pie.title} slices={s.pie.slices} /> : undefined}>
    {p.available && <Panel flush title="Items by margin" right={costEstimated ? <Est title="Some items have no recorded purchase cost">Some costs estimated</Est> : undefined}>
      <div className="scroll"><table className="dt"><thead><tr><th>Item</th><th className="r">Sales</th><th className="r">Share</th><th className="r">Avg price</th><th className="r">Avg cost</th><th className="r">Margin</th><th>Price trend</th></tr></thead><tbody>
        {[...p.rows].sort((x: any, y: any) => (y.marginPct ?? -9) - (x.marginPct ?? -9)).slice(0, 40).map((r: any) => <tr key={r.item} onClick={() => trace.item(r.item)}>
          <td className="nm">{r.item}<span className="sm">{r.qtySold.toLocaleString('en-IN')} {r.unit ?? 'units'} sold</span></td>
          <td className="r">{inr(r.revenue)}</td><td className="r">{pct(r.share, 1)}</td><td className="r">{inr(r.avgPrice)}</td>
          <td className="r">{r.avgCost != null ? inr(r.avgCost) : <Est>No cost</Est>}</td><td className="r">{r.marginPct != null ? <b className={r.marginPct < 0.1 ? 'neg' : ''}>{pct(r.marginPct, 0)}</b> : 'n/a'}</td>
          <td>{r.priceTrend != null ? <Tag tone={r.priceTrend < -0.05 ? 'bad' : r.priceTrend > 0.05 ? 'good' : ''}>{r.priceTrend > 0 ? '+' : ''}{(r.priceTrend * 100).toFixed(1)}%</Tag> : <span className="muted small">n/a</span>}</td></tr>)}
      </tbody></table></div>
    </Panel>}
    {stuck.length > 0 && <Panel flush title="Stock that has not moved">
      <div className="scroll"><table className="dt"><thead><tr><th>Item</th><th className="r">Value</th><th>Last sale</th></tr></thead><tbody>
        {stuck.map((r: any) => <tr key={r.item} onClick={() => trace.item(r.item)}><td className="nm">{r.item}</td><td className="r">{inr(r.closingValue)}</td><td>{r.daysSinceSale != null ? `${r.daysSinceSale} days ago` : 'Never sold'}</td></tr>)}
      </tbody></table></div>
    </Panel>}
  </QuestionPage>;
}
