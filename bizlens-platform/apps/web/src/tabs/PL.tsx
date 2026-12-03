import { Fragment, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { TabProps } from '../pages/Workspace';
import { Card, Delta, Kpi, Money, Section, Seg, Traced, cmp } from '../ui';
import { Chart, COLORS } from '../chart';
import { dateLabel, inr, monthLabel, pct } from '../fmt';
import { Findings } from './common';
import { Products } from './Products';
import { Classify } from './Classify';

const GROUPS: [string, string][] = [['sales', 'Sales'], ['direct_inc', 'Direct income'], ['purchase', 'Purchases'], ['direct_exp', 'Direct expenses']];
const BELOW: [string, string][] = [['indirect_exp', 'Indirect expenses'], ['indirect_inc', 'Other income']];

export function PL(props: TabProps) {
  const { a, c, staff, reload } = props;
  const p = a.pl, r = a.report, m = r.monthly, mo = a.monthly;
  const [view, setView] = useState<'profit' | 'costs'>('profit');
  const s3 = cmp(mo.sales), n3 = cmp(mo.result);
  const split = a.classification.filter((x: any) => x.kind !== 'interest' && x.cls !== 'ignore');
  const vcRows = split.map((x: any) => ({ name: x.ledger, v: x.total * x.varShare })).filter((x: any) => x.v > 0).sort((x: any, y: any) => y.v - x.v);
  const fcRows = split.map((x: any) => ({ name: x.ledger, v: x.total * (1 - x.varShare) })).filter((x: any) => x.v > 0).sort((x: any, y: any) => y.v - x.v);
  const vcTot = vcRows.reduce((t: number, x: any) => t + x.v, 0), fcTot = fcRows.reduce((t: number, x: any) => t + x.v, 0);
  const comp = [{ k: 'Variable costs', v: m.VCm, c: '#a5b4fc' }, { k: 'Fixed costs', v: m.FCm, c: '#64748b' }, { k: m.opProfit < 0 ? 'Operating loss' : 'Operating profit', v: Math.abs(m.opProfit), c: m.opProfit < 0 ? '#ef4444' : '#10b981' }];
  const compTot = comp.reduce((t, x) => t + x.v, 0) || 1;

  return <div className="stack">
    <div className="grid g4">
      <Kpi label="Sales / month" value={inr(m.Rm)} spark={mo.sales.slice(-12)} delta={s3 && <Delta cur={s3.cur} prev={s3.prev} label="vs prior 3 mo" />} sub={`${inr(p.revenue)} in period`} />
      <Kpi label="Contribution margin" value={pct(m.cmPct)} sub={`${inr(m.contribution)} / month after variable costs`} />
      <Kpi label="Operating profit / month" value={inr(m.opProfit)} tone={m.opProfit < 0 ? 'bad' : ''} spark={mo.result.slice(-12)} delta={n3 && <Delta cur={n3.cur} prev={n3.prev} label="vs prior 3 mo" />} sub={`${pct(m.opPct)} of sales`} />
      <Kpi label="Net profit (period)" value={inr(p.netProfit)} tone={p.netProfit < 0 ? 'bad' : ''} sub={`${pct(p.netMargin)} of sales · gross margin ${pct(p.grossMargin)}`} />
    </div>

    <div className="grid g2">
      <Card title="Where each ₹100 of sales goes" right={<span className="sub">monthly average</span>}>
        <div className="splitbar">{comp.map((x) => <i key={x.k} style={{ width: `${(x.v / compTot) * 100}%`, background: x.c }} />)}</div>
        <div className="legend">{comp.map((x) => <div className="it" key={x.k}><span className="dot" style={{ background: x.c }} /><div>{x.k}<b className="num">{inr(x.v)}</b>{pct(x.v / (m.Rm || 1), 0)} of sales</div></div>)}</div>
      </Card>
      <Card title="Break-even" right={<span className="sub">{a.breakEven ? (a.breakEven.isLoss ? 'Not reached in a month' : `Costs covered by day ${Math.round(a.breakEven.beDays)}`) : ''}</span>}>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="grow"><div className="sub">Sales needed to cover all costs</div><div className="num" style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-.02em' }}>{inr(m.beSales)}<span className="sub"> / month</span></div></div>
          <div className="right"><div className="sub">Margin of safety</div><div className="num" style={{ fontSize: 24, fontWeight: 600 }}>{pct(m.mosPct, 0)}</div></div>
        </div>
        <div className="bar" style={{ marginTop: 12, height: 8 }}><i style={{ width: `${Math.max(0, Math.min(100, m.mosPct * 100))}%`, background: m.mosPct < 0.1 ? COLORS.red : m.mosPct < 0.25 ? COLORS.amber : COLORS.green }} /></div>
        <details style={{ marginTop: 10 }}><summary className="link small">Show the maths</summary>
          <p className="small muted" style={{ margin: '8px 0 0' }}>Fixed costs {inr(m.FCm)} ÷ contribution margin {pct(m.cmPct)} = <b className="num">{inr(m.beSales)}</b> of sales a month. At that level profit is exactly zero. You sell {inr(m.Rm)}, so sales can fall {pct(m.mosPct, 0)} before you make a loss.</p></details>
      </Card>
    </div>

    <Card title="Month by month" right={<Seg value={view} onChange={setView} options={[['profit', 'Sales & profit'], ['costs', 'Costs']]} />}>
      <Chart height={260} option={view === 'profit' ? {
        legend: { top: 0, left: 0, icon: 'circle', itemWidth: 8 }, xAxis: { type: 'category', data: mo.months.map(monthLabel) },
        series: [{ name: 'Sales', type: 'bar', data: mo.sales, itemStyle: { color: COLORS.teal2, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 22 }, { name: 'Profit', type: 'line', data: mo.result, itemStyle: { color: COLORS.teal }, lineStyle: { width: 2.5 }, symbol: 'none', smooth: true }]
      } : {
        legend: { top: 0, left: 0, icon: 'circle', itemWidth: 8 }, xAxis: { type: 'category', data: mo.months.map(monthLabel) },
        series: [{ name: 'Purchases', type: 'bar', stack: 'c', data: mo.purchases, itemStyle: { color: COLORS.teal2 }, barMaxWidth: 22 }, { name: 'Direct expenses', type: 'bar', stack: 'c', data: mo.directExp, itemStyle: { color: '#c7d2fe' } }, { name: 'Indirect expenses', type: 'bar', stack: 'c', data: mo.indirectExp, itemStyle: { color: '#94a3b8', borderRadius: [3, 3, 0, 0] } }]
      }} />
    </Card>

    <div className="grid g2">
      <CostBreakdown title="What eats into contribution" sub="Variable costs — rise and fall with sales" rows={vcRows} total={vcTot} sales={p.revenue} color={COLORS.teal2} />
      <CostBreakdown title="Where fixed overheads sit" sub="Fixed costs — due whatever you sell" rows={fcRows} total={fcTot} sales={p.revenue} color="#64748b" />
    </div>

    <Section open title="Profit & loss statement" sub="Click a group to open it, a ledger to see its vouchers" right={<span className="sub">{dateLabel(p.from)} → {dateLabel(p.to)}</span>}>
      <Statement p={p} />
    </Section>
    {a.products?.available && <Section title="Products & prices" sub={`${a.products.rows.length} item${a.products.rows.length === 1 ? '' : 's'} · margins, price and volume effects`}><Products {...props} /></Section>}
    <Section title="Cost leakage" sub={`${a.leakage.length} finding${a.leakage.length === 1 ? '' : 's'} — creeping rates, duplicates, odd journals`}><Findings items={a.leakage} companyId={c.id} staff={staff} onTracked={reload} /></Section>
    {staff && <Section title="Cost classification" sub="How each cost is treated: fixed, variable or semi — you can correct it"><Classify {...props} /></Section>}
  </div>;
}

function CostBreakdown({ title, sub, rows, total, sales, color }: { title: string; sub: string; rows: { name: string; v: number }[]; total: number; sales: number; color: string }) {
  const top = rows.slice(0, 7);
  const lead = rows[0];
  return <Card title={title} right={<span className="sub">{sub}</span>}>
    {top.length ? <Chart height={Math.max(150, top.length * 30 + 20)} option={{
      grid: { left: 4, right: 70, top: 4, bottom: 4, containLabel: true }, tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => inr(v) },
      yAxis: { type: 'category', inverse: true, data: top.map((x) => x.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: '#475569', fontSize: 12 } }, xAxis: { type: 'value', show: false },
      series: [{ type: 'bar', data: top.map((x) => x.v), barWidth: 14, itemStyle: { color, borderRadius: 4 }, label: { show: true, position: 'right', formatter: (q: any) => inr(q.value), color: '#475569', fontSize: 11.5 } }]
    }} /> : <div className="empty">Nothing in this group.</div>}
    {lead && total > 0 && <p className="sub" style={{ margin: '8px 0 0' }}><b>{lead.name}</b> is {pct(lead.v / total, 0)} of this group and {pct(lead.v / (sales || 1), 1)} of sales.</p>}
  </Card>;
}

function Statement({ p }: { p: any }) {
  const [open, setOpen] = useState<Record<string, boolean>>({ sales: false, indirect_exp: true });
  const lines = (k: string): any[] => p.lines[k] ?? [];
  const tot = (k: string) => lines(k).reduce((t, l) => t + Math.abs(l.amount), 0);
  const pc = (v: number) => (p.revenue ? pct(Math.abs(v) / p.revenue, 1) : '');
  const grp = (k: string, label: string, sign: 1 | -1 = 1) => {
    const L = lines(k); if (!L.length) return null; const isOpen = !!open[k];
    return <Fragment key={k}>
      <tr className={`g ${isOpen ? 'open' : ''}`} onClick={() => setOpen({ ...open, [k]: !isOpen })}><td><ChevronRight className="lu" />{label}</td><td className="r small muted">{pc(tot(k))}</td><td className="r"><Money v={sign * tot(k)} /></td></tr>
      {isOpen && L.map((l) => <tr className="l" key={k + l.ledger}><td><Traced ledger={l.ledger}>{l.ledger}</Traced></td><td className="r small muted">{pc(l.amount)}</td><td className="r"><Money v={sign * Math.abs(l.amount)} /></td></tr>)}
    </Fragment>;
  };
  return <div className="scroll"><table className="tree"><thead><tr><th>Line</th><th className="r">% of sales</th><th className="r">Amount</th></tr></thead><tbody>
    {grp('sales', 'Sales')}{grp('direct_inc', 'Direct income')}{grp('purchase', 'Purchases')}{grp('direct_exp', 'Direct expenses')}
    {(p.openingStock !== 0 || p.closingStock !== 0) && <tr className="l"><td className="muted">Change in stock (opening {inr(p.openingStock)} → closing {inr(p.closingStock)})</td><td /><td className="r muted"><Money v={p.closingStock - p.openingStock} /></td></tr>}
    <tr className="t"><td>Gross profit</td><td className="r small">{pct(p.grossMargin)}</td><td className="r"><Money v={p.grossProfit} /></td></tr>
    {BELOW.map(([k, l]) => grp(k, l))}
    <tr className="t"><td>Net profit</td><td className="r small">{pct(p.netMargin)}</td><td className="r"><Money v={p.netProfit} /></td></tr>
  </tbody></table></div>;
}
