import type { TabProps } from '../pages/Workspace';
import { Badge, Card, Stat, Traced } from '../ui';
import { Chart, COLORS } from '../chart';
import { days, inr, monthLabel, num, pct } from '../fmt';
import { Findings, Gauge, LEVEL_TONE } from './common';

const MAXES: Record<string, number> = { liquidity: 250, discipline: 200, structure: 200, concentration: 150, networth: 200 };
const NAMES: Record<string, string> = { liquidity: 'Liquidity', discipline: 'Discipline', structure: 'Structure', concentration: 'Concentration', networth: 'Net worth' };

export function Overview({ c, a, staff, reload, present }: TabProps) {
  if (a.mode === 'manual' && !a.report) return <Card><div className="empty">{a.note ?? 'Enter a period to begin.'} <a href={`#/c/${c.id}/manual`}>Enter figures →</a></div></Card>;
  const r = a.report, m = r.monthly, h = r.health;
  const tally = a.mode === 'tally';
  const hist: any[] = a.history ?? [];
  return <div className="stack">
    <div className="grid g21">
      <Card title="Business health score" right={tally && a.reconcile && <Badge tone={a.reconcile.status === 'verified' ? 'good' : a.reconcile.status === 'differences' ? 'bad' : ''}>{a.reconcile.status === 'verified' ? '✓ Matches Tally' : a.reconcile.status === 'differences' ? 'Differs from Tally' : 'Not verifiable'}</Badge>}>
        <div className="row wrap gap16" style={{ alignItems: 'flex-start' }}>
          <Gauge value={a.score.total} max={a.score.max} label="BizLens score" band={a.score.band} />
          <div className="grow stack8" style={{ minWidth: 220 }}>
            {Object.entries(a.score.scores).map(([k, v]) => <div key={k}><div className="row small"><span className="grow">{NAMES[k]}</span><b className="num">{v as number}/{MAXES[k]}</b></div><div className="bar"><i style={{ width: `${((v as number) / MAXES[k]) * 100}%`, background: (v as number) / MAXES[k] > 0.7 ? COLORS.green : (v as number) / MAXES[k] > 0.45 ? COLORS.amber : COLORS.red }} /></div></div>)}
          </div>
        </div>
      </Card>
      <Card title="At a glance"><div className="stack8">
        {a.ratings && Object.entries({ cashRunway: 'Cash runway', deRatio: 'Debt vs equity', icr: 'Interest cover', profit: 'Operating profit', mos: 'Margin of safety' }).map(([k, label]) => a.ratings[k] && <div className="row" key={k}><span className="grow">{label}</span><Badge tone={LEVEL_TONE(a.ratings[k].level)}>{a.ratings[k].label}</Badge></div>)}
        {tally && a.bridge && <div className="small muted" style={{ marginTop: 8 }}>{a.bridge.headline}</div>}
      </div></Card>
    </div>

    <div className="grid g4">
      <Stat label="Sales / month" value={<Traced figure="revenue" label="Sales">{inr(m.Rm)}</Traced>} sub={a.pl ? `${inr(a.pl.revenue)} in period` : undefined} />
      <Stat label="Contribution margin" value={pct(m.cmPct)} sub={`${inr(m.contribution)} / month`} />
      <Stat label="Operating profit / month" value={inr(m.opProfit)} sub={`${pct(m.opPct)} of sales`} tone={m.opProfit < 0 ? 'bad' : 'good'} />
      <Stat label="Break-even sales / month" value={inr(m.beSales)} sub={`Margin of safety ${pct(m.mosPct, 0)}`} tone={m.mosPct < 0.1 ? 'warn' : ''} />
      <Stat label="Cash & bank" value={<Traced figure="cash" label="Cash & bank">{inr(r.bs.cash)}</Traced>} sub={h.cashRunway != null ? `${num(h.cashRunway)} months of fixed costs` : undefined} />
      <Stat label="Days to collect" value={days(a.wc?.dso)} sub={`Stock ${days(a.wc?.dio)} · Pay ${days(a.wc?.dpo)}`} />
      <Stat label="Cash locked in operations" value={inr(a.wc?.cashLocked)} sub={`Costs ≈ ${inr(a.wc?.financingCostPerMonth)} / month`} />
      <Stat label="Profit days in a year" value={a.breakEven ? `${Math.round(a.breakEven.profitDays)}` : '—'} sub={a.breakEven ? `Break-even by day ${Math.round(a.breakEven.beDays)}` : undefined} />
    </div>

    <Card title="What needs your attention" right={!present && <span className="sub">Ranked by rupee impact</span>}>
      <Findings items={a.findings} limit={present ? 5 : 8} companyId={c.id} staff={staff && !present} onTracked={reload} />
    </Card>

    {tally && !present && <div className="grid g2">
      <Card title="Sales and profit by month"><Chart height={250} option={{
        legend: { top: 0, right: 0 }, xAxis: { type: 'category', data: a.monthly.months.map(monthLabel) },
        series: [{ name: 'Sales', type: 'bar', data: a.monthly.sales, itemStyle: { color: COLORS.teal2 } }, { name: 'Profit', type: 'line', data: a.monthly.result, itemStyle: { color: COLORS.navy }, smooth: true }]
      }} /></Card>
      <Card title="Cash — next 13 weeks"><Chart height={250} option={{
        xAxis: { type: 'category', data: a.cash13.weeks.map((w: any) => `W${w.week}`) },
        series: [{ name: 'Closing cash', type: 'line', data: a.cash13.weeks.map((w: any) => w.closing), areaStyle: { color: 'rgba(14,107,99,.12)' }, itemStyle: { color: COLORS.teal }, markLine: { silent: true, symbol: 'none', data: [{ yAxis: 0 }], lineStyle: { color: COLORS.red } } }]
      }} />{a.cash13.firstShortfallWeek != null && <div className="notice bad" style={{ marginTop: 8 }}>Cash runs short in week {a.cash13.firstShortfallWeek} unless something changes.</div>}</Card>
    </div>}
    {!tally && hist.length > 1 && !present && <Card title="Your trend, period by period"><Chart option={{ legend: { top: 0, right: 0 }, xAxis: { type: 'category', data: hist.map((x) => x.label) }, series: [{ name: 'Sales / month', type: 'bar', data: hist.map((x) => x.salesMonthly), itemStyle: { color: COLORS.teal2 } }, { name: 'Profit / month', type: 'line', data: hist.map((x) => x.profitMonthly), itemStyle: { color: COLORS.navy } }] }} /></Card>}
    {a.note && <div className="sub">{a.note}</div>}
  </div>;
}
