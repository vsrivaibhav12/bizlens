import type { TabProps } from '../pages/Workspace';
import { Badge, Card, Money, Notice, Stat, Traced } from '../ui';
import { Chart, COLORS } from '../chart';
import { days, inr, pct } from '../fmt';
import { Findings } from './common';

export function Customers({ a, c, staff, reload }: TabProps) {
  const cu = a.customers;
  if (!cu.rows.length) return <Notice>No customer invoices found in this period.</Notice>;
  const top = [...cu.rows].sort((x, y) => y.netContribution - x.netContribution).slice(0, 10);
  return <div className="stack">
    <div className="grid g4">
      <Stat label="Owed to you" value={inr(cu.totalOutstanding)} /><Stat label="Overdue" value={inr(cu.totalOverdue)} tone={cu.totalOverdue > 0 ? 'warn' : ''} sub={cu.totalOutstanding ? pct(cu.totalOverdue / cu.totalOutstanding, 0) + ' of outstanding' : ''} />
      <Stat label="Biggest customer" value={pct(cu.concentration.top1, 0)} sub="of sales" /><Stat label="Top 3 customers" value={pct(cu.concentration.top3, 0)} sub={`Top 5: ${pct(cu.concentration.top5, 0)}`} />
    </div>
    <Findings items={cu.findings} companyId={c.id} staff={staff} onTracked={reload} />
    <Card title="Who really makes you money" right={<span className="sub">Profit after the cost of waiting for their money</span>}><Chart height={Math.max(200, top.length * 30 + 40)} option={{
      grid: { left: 8, right: 20, top: 8, bottom: 8, containLabel: true }, tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => inr(v) },
      yAxis: { type: 'category', inverse: true, data: top.map((r: any) => r.name), axisLabel: { color: '#667082' } }, xAxis: { type: 'value', axisLabel: { color: '#667082', formatter: (v: number) => inr(v) } },
      series: [{ type: 'bar', data: top.map((r: any) => ({ value: r.netContribution, itemStyle: { color: r.netContribution < 0 ? COLORS.red : COLORS.teal } })) }]
    }} /></Card>
    <Card title="Customer by customer"><div className="scroll"><table><thead><tr><th>Customer</th><th className="r">Sales</th><th className="r">Share</th><th className="r">Pays in</th><th className="r">Trend</th><th className="r">Owes</th><th className="r">Overdue</th><th className="r">Margin</th><th className="r">Credit limit</th><th>Risk</th></tr></thead><tbody>
      {cu.rows.map((r: any) => <tr key={r.name}><td><Traced ledger={r.name}>{r.name}</Traced>{r.riskReasons?.length > 0 && <div className="small muted">{r.riskReasons.join('; ')}</div>}</td>
        <td className="r"><Money v={r.sales} /></td><td className="r">{pct(r.shareOfSales, 0)}</td><td className="r">{days(r.avgDaysToPay)}<div className="small muted">terms {days(r.creditPeriod)}</div></td>
        <td className={`r ${r.trendDays > 5 ? 'neg' : r.trendDays < -5 ? 'pos' : ''}`}>{r.trendDays > 0 ? '+' : ''}{Math.round(r.trendDays)} d</td>
        <td className="r"><Money v={r.outstanding} /></td><td className="r"><Money v={r.overdue} /></td><td className="r">{pct(r.marginPct, 0)}</td><td className="r"><Money v={r.suggestedCreditLimit} /></td><td><Badge tone={r.risk}>{r.risk}</Badge></td></tr>)}
    </tbody></table></div><p className="sub">{cu.note}</p></Card>
  </div>;
}
