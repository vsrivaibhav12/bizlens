import type { TabProps } from '../pages/Workspace';
import { Badge, Card, Delta, Kpi, Notice, cmp } from '../ui';
import { Chart, COLORS } from '../chart';
import { days, inr, monthLabel, num, pct } from '../fmt';
import { Findings, Gauge, HealthCards } from './common';

const MAXES: Record<string, number> = { liquidity: 250, discipline: 200, structure: 200, concentration: 150, networth: 200 };
const NAMES: Record<string, string> = { liquidity: 'Liquidity', discipline: 'Discipline', structure: 'Structure', concentration: 'Concentration', networth: 'Net worth' };

export function Overview({ c, a, staff, reload, present, hist }: TabProps) {
  if (a.mode === 'manual' && !a.report) return <Card><div className="empty">{a.note ?? 'Enter a period to begin.'} <a href={`#/c/${c.id}/manual`}>Enter figures →</a></div></Card>;
  const r = a.report, m = r.monthly, h = r.health;
  const tally = a.mode === 'tally';
  const mh: any[] = tally ? (hist ?? []) : (a.history ?? []);
  const s3 = tally ? cmp(a.monthly.sales) : null, n3 = tally ? cmp(a.monthly.result) : null;
  return <div className="stack">
    <div className="grid g4">
      <Kpi label="Sales / month" value={inr(m.Rm)} spark={tally ? a.monthly.sales.slice(-12) : mh.map((x) => x.salesMonthly)} delta={s3 && <Delta cur={s3.cur} prev={s3.prev} label="vs prior 3 mo" />} sub={tally && a.pl ? `${inr(a.pl.revenue)} in period` : undefined} />
      <Kpi label="Operating profit / month" value={inr(m.opProfit)} tone={m.opProfit < 0 ? 'bad' : ''} spark={tally ? a.monthly.result.slice(-12) : mh.map((x) => x.profitMonthly)} delta={n3 && <Delta cur={n3.cur} prev={n3.prev} label="vs prior 3 mo" />} sub={`${pct(m.opPct)} of sales`} />
      <Kpi label="Cash & bank" value={inr(r.bs.cash)} spark={tally ? mh.map((x) => x.cash) : undefined} sub={h.cashRunway != null ? `${num(h.cashRunway)} months of fixed costs` : undefined} />
      <Kpi label="Days to collect" value={days(a.wc?.dso)} sub={`Stock ${days(a.wc?.dio)} · pay ${days(a.wc?.dpo)}`} spark={tally ? mh.map((x) => x.dso) : undefined} />
    </div>

    <div className="grid g21">
      <Card title="What needs your attention" right={!present && <span className="sub">Ranked by rupee impact</span>}>
        <Findings items={a.findings} limit={present ? 5 : 6} companyId={c.id} staff={staff && !present} onTracked={reload} />
      </Card>
      <Card title="Business health score" right={tally && a.reconcile && <Badge tone={a.reconcile.status === 'verified' ? 'good' : a.reconcile.status === 'differences' ? 'bad' : ''}>{a.reconcile.status === 'verified' ? '✓ Matches Tally' : a.reconcile.status === 'differences' ? 'Differs from Tally' : 'Not verifiable'}</Badge>}>
        <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 14 }}>
          <div style={{ alignSelf: 'center', textAlign: 'center' }}><Gauge value={a.score.total} max={a.score.max} label="BizLens score" /><div style={{ fontWeight: 600, marginTop: -4 }}>{a.score.band}</div></div>
          <div className="stack8">{Object.entries(a.score.scores).map(([k, v]) => { const f = (v as number) / MAXES[k]; return <div key={k}><div className="row small"><span className="grow">{NAMES[k]}</span><b className="num">{v as number}<span className="faint">/{MAXES[k]}</span></b></div><div className="bar"><i style={{ width: `${f * 100}%`, background: f > 0.7 ? COLORS.green : f > 0.45 ? COLORS.amber : COLORS.red }} /></div></div>; })}</div>
          {tally && a.bridge && <p className="sub" style={{ margin: 0 }}>{a.bridge.headline}</p>}
        </div>
      </Card>
    </div>

    {tally && !present && <div className="grid g2">
      <Card title="Sales and profit by month"><Chart height={250} option={{
        legend: { top: 0, left: 0, icon: 'circle', itemWidth: 8 }, xAxis: { type: 'category', data: a.monthly.months.map(monthLabel) },
        series: [{ name: 'Sales', type: 'bar', data: a.monthly.sales, itemStyle: { color: COLORS.teal2, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 20 }, { name: 'Profit', type: 'line', data: a.monthly.result, itemStyle: { color: COLORS.teal }, lineStyle: { width: 2.5 }, symbol: 'none', smooth: true }]
      }} /></Card>
      <Card title="Cash — next 13 weeks" right={a.cash13.firstShortfallWeek != null ? <Badge tone="bad">Short in week {a.cash13.firstShortfallWeek}</Badge> : <Badge tone="good">No shortfall</Badge>}><Chart height={250} option={{
        xAxis: { type: 'category', data: a.cash13.weeks.map((w: any) => `W${w.week}`) },
        series: [{ name: 'Closing cash', type: 'line', data: a.cash13.weeks.map((w: any) => w.closing), symbol: 'none', lineStyle: { width: 2.5 }, areaStyle: { color: 'rgba(79,70,229,.10)' }, itemStyle: { color: COLORS.teal }, markLine: { silent: true, symbol: 'none', data: [{ yAxis: 0 }], lineStyle: { color: COLORS.red } } }]
      }} /></Card>
    </div>}
    {!tally && mh.length > 1 && !present && <Card title="Your trend, period by period"><Chart option={{ legend: { top: 0, left: 0, icon: 'circle', itemWidth: 8 }, xAxis: { type: 'category', data: mh.map((x) => x.label) }, series: [{ name: 'Sales / month', type: 'bar', data: mh.map((x) => x.salesMonthly), itemStyle: { color: COLORS.teal2, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 28 }, { name: 'Profit / month', type: 'line', data: mh.map((x) => x.profitMonthly), itemStyle: { color: COLORS.teal } }] }} /></Card>}
    {!tally && a.healthView && !present && <HealthCards view={a.healthView} />}
    {a.note && <Notice>{a.note}</Notice>}
  </div>;
}
