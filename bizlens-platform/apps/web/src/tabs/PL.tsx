import type { TabProps } from '../pages/Workspace';
import { Card, Money, Stat, Traced } from '../ui';
import { Chart, COLORS } from '../chart';
import { inr, monthLabel, pct } from '../fmt';

const GROUPS: [string, string][] = [['sales', 'Sales'], ['direct_inc', 'Direct income'], ['purchase', 'Purchases'], ['direct_exp', 'Direct expenses'], ['indirect_exp', 'Indirect expenses'], ['indirect_inc', 'Other income']];

export function PL({ a }: TabProps) {
  const p = a.pl;
  return <div className="stack">
    <div className="grid g4">
      <Stat label="Sales" value={inr(p.revenue)} /><Stat label="Gross profit" value={inr(p.grossProfit)} sub={`${pct(p.grossMargin)} margin`} />
      <Stat label="Net profit" value={inr(p.netProfit)} sub={`${pct(p.netMargin)} of sales`} tone={p.netProfit < 0 ? 'bad' : 'good'} /><Stat label="Indirect expenses" value={inr(p.indirectExpenses)} />
    </div>
    <div className="grid g2">
      <Card title="Profit & loss — every line is clickable">
        <table><tbody>
          {GROUPS.map(([k, label]) => { const lines: any[] = p.lines[k] ?? []; if (!lines.length) return null; const tot = lines.reduce((t, l) => t + Math.abs(l.amount), 0);
            return <><tr key={k}><td colSpan={2}><b>{label}</b></td><td className="r"><b><Money v={tot} /></b></td></tr>
              {lines.map((l) => <tr key={k + l.ledger}><td style={{ paddingLeft: 24 }}><Traced ledger={l.ledger}>{l.ledger}</Traced></td><td className="r small muted">{p.revenue ? pct(Math.abs(l.amount) / p.revenue) : ''}</td><td className="r"><Money v={Math.abs(l.amount)} /></td></tr>)}</>; })}
        </tbody>
          <tfoot><tr><td colSpan={2}>Net profit</td><td className="r"><Money v={p.netProfit} /></td></tr></tfoot></table>
        {(p.openingStock !== 0 || p.closingStock !== 0) && <p className="sub">Includes opening stock {inr(p.openingStock)} and closing stock {inr(p.closingStock)}.</p>}
      </Card>
      <Card title="Month by month"><Chart height={340} option={{
        legend: { top: 0, right: 0 }, xAxis: { type: 'category', data: a.monthly.months.map(monthLabel) },
        series: [{ name: 'Sales', type: 'bar', data: a.monthly.sales, itemStyle: { color: COLORS.teal2 } }, { name: 'Purchases', type: 'bar', data: a.monthly.purchases, itemStyle: { color: COLORS.grey } }, { name: 'Profit', type: 'line', data: a.monthly.result, itemStyle: { color: COLORS.navy } }]
      }} /></Card>
    </div>
  </div>;
}
