import { useEffect, useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Badge, Card, Money, Notice, Spinner, Stat, useLoad } from '../ui';
import { Chart, COLORS } from '../chart';
import { inr, monthLabel, parseNum, typeInr } from '../fmt';
import { Findings } from './common';

const band = (months: string[], s: any, color: string, name: string) => [
  { name: `${name} (low)`, type: 'line', data: s.low, stack: `${name}-b`, lineStyle: { opacity: 0 }, symbol: 'none', tooltip: { show: false } },
  { name: `${name} range`, type: 'line', data: s.high.map((h: number, i: number) => h - s.low[i]), stack: `${name}-b`, lineStyle: { opacity: 0 }, symbol: 'none', areaStyle: { color, opacity: 0.18 }, tooltip: { show: false } }
];

export function Forecast({ a, c, staff, reload, present }: TabProps) {
  if (a.mode === 'manual') return <ManualOutlook a={a} />;
  const f = a.forecast, w = a.cash13;
  const hm: string[] = f.history.months;
  const labels = [...hm.map(monthLabel), ...f.months.map(monthLabel)];
  const pad = (arr: number[], last?: number) => (last === undefined ? [...Array(hm.length).fill(null), ...arr] : [...Array(hm.length - 1).fill(null), last, ...arr]);
  return <div className="stack">
    <div className="grid g4">
      <Stat label="Next 12 months — sales" value={inr(f.annualSales)} /><Stat label="Next 12 months — profit" value={inr(f.annualProfit)} tone={f.annualProfit < 0 ? 'bad' : ''} />
      <Stat label="Lowest cash, next 13 weeks" value={inr(w.minCash)} sub={`in week ${w.minWeek}`} tone={w.minCash < 0 ? 'bad' : ''} /><Stat label="Collections at risk" value={inr(w.collectionsAtRisk)} />
    </div>
    <Findings items={[...w.findings, ...f.findings]} companyId={c.id} staff={staff && !present} onTracked={reload} />
    <Card title="Cash, week by week" right={<span className="sub">Opening {inr(w.openingCash)}</span>}>
      <Chart height={300} option={{
        legend: { top: 0, right: 0 }, xAxis: { type: 'category', data: w.weeks.map((x: any) => `W${x.week}`) },
        series: [{ name: 'In', type: 'bar', data: w.weeks.map((x: any) => x.inflowExisting + x.inflowNew), itemStyle: { color: COLORS.teal2 } }, { name: 'Out', type: 'bar', data: w.weeks.map((x: any) => -(x.outSuppliersExisting + x.outSuppliersNew + x.outFixed + x.outTaxes + x.outDebt)), itemStyle: { color: COLORS.grey } },
          { name: 'Closing cash', type: 'line', data: w.weeks.map((x: any) => x.closing), itemStyle: { color: COLORS.navy }, markLine: { silent: true, symbol: 'none', data: [{ yAxis: 0 }], lineStyle: { color: COLORS.red } } }]
      }} />
      {!present && <details><summary className="small muted" style={{ cursor: 'pointer' }}>How this was worked out</summary><ul className="small muted">{w.assumptions.map((s: string) => <li key={s}>{s}</li>)}</ul>
        {w.topCollectionRisks?.length > 0 && <table><thead><tr><th>Collection at risk</th><th className="r">Amount</th></tr></thead><tbody>{w.topCollectionRisks.map((r: any, i: number) => <tr key={i}><td>{r.name ?? r.customer}</td><td className="r"><Money v={r.amount} /></td></tr>)}</tbody></table>}</details>}
    </Card>
    <Card title="Next 12 months" right={<span className="sub">Shaded area = likely range (80%)</span>}>
      <Chart height={300} option={{
        legend: { top: 0, right: 0, data: ['Sales', 'Profit'] }, xAxis: { type: 'category', data: labels },
        series: [{ name: 'Sales', type: 'line', data: [...f.history.sales, ...Array(f.months.length).fill(null)], itemStyle: { color: COLORS.teal } },
          { name: 'Sales', type: 'line', data: pad(f.sales.point, f.history.sales[hm.length - 1]), itemStyle: { color: COLORS.teal }, lineStyle: { type: 'dashed' } }, ...band(hm, { low: pad(f.sales.low), high: pad(f.sales.high) }, COLORS.teal, 'Sales'),
          { name: 'Profit', type: 'line', data: [...f.history.profit, ...Array(f.months.length).fill(null)], itemStyle: { color: COLORS.navy } },
          { name: 'Profit', type: 'line', data: pad(f.profit.point, f.history.profit[hm.length - 1]), itemStyle: { color: COLORS.navy }, lineStyle: { type: 'dashed' } }]
      }} />
      <p className="sub">Sales: {f.sales.method}. Profit: {f.profit.method}.</p>
      {!present && <table><thead><tr><th>What moves next quarter</th><th className="r">Last 3 months</th><th className="r">Next 3 months</th><th className="r">Change</th></tr></thead><tbody>
        {f.drivers.map((d: any) => <tr key={d.name}><td>{d.name} <Badge>{d.kind}</Badge></td><td className="r"><Money v={d.last3} /></td><td className="r"><Money v={d.next3} /></td><td className={`r ${d.changePct > 0 === (d.kind === 'customer') ? 'pos' : 'neg'}`}>{(d.changePct * 100).toFixed(0)}%</td></tr>)}</tbody></table>}
    </Card>
    {!present && <BudgetCard c={c} a={a} staff={staff} />}
  </div>;
}

function ManualOutlook({ a }: { a: any }) {
  const h: any[] = a.history ?? [];
  if (h.length < 2 || !a.forecast) return <Notice>Add at least two periods in <b>Enter figures</b> to see your trend and outlook. The more periods you keep, the better the outlook.</Notice>;
  const n = a.forecast.sales.point.length;
  const labels = [...h.map((x) => x.label), ...Array.from({ length: n }, (_, i) => `+${i + 1}`)];
  const pad = (arr: number[]) => [...Array(h.length).fill(null), ...arr];
  return <div className="stack"><Card title="Where you are heading" right={<span className="sub">Shaded = likely range</span>}><Chart height={320} option={{
    legend: { top: 0, right: 0, data: ['Sales / month', 'Profit / month'] }, xAxis: { type: 'category', data: labels },
    series: [{ name: 'Sales / month', type: 'line', data: [...h.map((x) => x.salesMonthly), ...Array(n).fill(null)], itemStyle: { color: COLORS.teal } }, { name: 'Sales / month', type: 'line', data: pad(a.forecast.sales.point), lineStyle: { type: 'dashed' }, itemStyle: { color: COLORS.teal } }, ...band([], { low: pad(a.forecast.sales.low), high: pad(a.forecast.sales.high) }, COLORS.teal, 'Sales'),
      { name: 'Profit / month', type: 'line', data: [...h.map((x) => x.profitMonthly), ...Array(n).fill(null)], itemStyle: { color: COLORS.navy } }, { name: 'Profit / month', type: 'line', data: pad(a.forecast.profit.point), lineStyle: { type: 'dashed' }, itemStyle: { color: COLORS.navy } }]
  }} /><p className="sub">Sales: {a.forecast.sales.method}. Profit: {a.forecast.profit.method}.</p></Card></div>;
}

function BudgetCard({ c, a, staff }: { c: any; a: any; staff: boolean }) {
  const months: string[] = a.monthly.months;
  const lines = useLoad<any[]>(() => api(`/api/companies/${c.id}/budget`), [c.id]);
  const variance = useLoad<any>(() => api(`/api/companies/${c.id}/budget/variance`), [c.id]);
  const [sales, setSales] = useState<Record<string, string>>({}), [profit, setProfit] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false), [annual, setAnnual] = useState({ sales: '', profit: '' });
  useEffect(() => {
    if (!lines.data) return;
    const s: Record<string, string> = {}, p: Record<string, string> = {};
    for (const l of lines.data) { if (l.key === '#sales') s[l.month] = typeInr(String(l.amount)); if (l.key === '#netprofit') p[l.month] = typeInr(String(l.amount)); }
    setSales(s); setProfit(p);
  }, [lines.data]);
  const spread = () => {
    const s: Record<string, string> = {}, p: Record<string, string> = {};
    for (const m of months) { s[m] = typeInr(String(Math.round(parseNum(annual.sales) / 12))); p[m] = typeInr(String(Math.round(parseNum(annual.profit) / 12))); }
    setSales(annual.sales ? s : sales); setProfit(annual.profit ? p : profit);
  };
  const save = async () => {
    setSaving(true);
    const out: any[] = [];
    for (const m of months) { if (sales[m]) out.push({ month: m, key: '#sales', amount: parseNum(sales[m]) }); if (profit[m]) out.push({ month: m, key: '#netprofit', amount: parseNum(profit[m]) }); }
    await api(`/api/companies/${c.id}/budget`, { method: 'PUT', body: { lines: out } });
    lines.reload(); variance.reload(); setSaving(false);
  };
  const v = variance.data;
  return <Card title="Budget vs actual">
    {v?.rows?.length > 0 ? <div className="stack8"><p>{v.explanation}</p>
      <table><thead><tr><th>Line</th><th className="r">Budget</th><th className="r">Actual</th><th className="r">Difference</th></tr></thead><tbody>{v.rows.map((r: any) => <tr key={r.label}><td>{r.label}</td><td className="r"><Money v={r.budget} /></td><td className="r"><Money v={r.actual} /></td><td className={`r ${r.favourable ? 'pos' : 'neg'}`}>{inr(r.variance, { sign: true })}</td></tr>)}</tbody></table></div>
      : variance.loading ? <Spinner /> : <p className="sub">No budget set yet. {staff ? 'Set one below and BizLens will explain every variance.' : ''}</p>}
    {staff && <details style={{ marginTop: 12 }}><summary className="link">Set or change the budget</summary><div className="stack" style={{ marginTop: 10 }}>
      <div className="row wrap"><label className="f">Annual sales target<input value={annual.sales} onChange={(e) => setAnnual({ ...annual, sales: typeInr(e.target.value) })} /></label><label className="f">Annual profit target<input value={annual.profit} onChange={(e) => setAnnual({ ...annual, profit: typeInr(e.target.value) })} /></label><button className="btn" style={{ alignSelf: 'flex-end' }} onClick={spread}>Spread evenly</button></div>
      <div className="scroll"><table><thead><tr><th>Month</th><th className="r">Sales budget</th><th className="r">Profit budget</th></tr></thead><tbody>{months.map((m) => <tr key={m}><td>{monthLabel(m)}</td><td className="r"><input style={{ width: 130, textAlign: 'right' }} value={sales[m] ?? ''} onChange={(e) => setSales({ ...sales, [m]: typeInr(e.target.value) })} /></td><td className="r"><input style={{ width: 130, textAlign: 'right' }} value={profit[m] ?? ''} onChange={(e) => setProfit({ ...profit, [m]: typeInr(e.target.value) })} /></td></tr>)}</tbody></table></div>
      <div><button className="btn primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save budget'}</button></div></div></details>}
  </Card>;
}
