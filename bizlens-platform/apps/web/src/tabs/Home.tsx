import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Chart, COLORS } from '../chart';
import { dateLabel, inr, monthLabel } from '../fmt';
import { Est, Fcst, Fig, How, Page, Panel, Progress, Skeleton, Strip, Waffle } from '../kit';
import { Notice, useLoad, useTrace } from '../ui';
import { NoData } from '../pages/Workspace';

const GO: Record<string, string> = { costs: 'costs', customers: 'customers', products: 'products', stock: 'products', cash: 'cash', debt: 'cash' };

export function Home({ c, a, reload }: TabProps) {
  const h = useLoad<any>(() => api(`/api/companies/${c.id}/home`), [c.id, c.last_sync_at, c.data_version]);
  const trace = useTrace();
  if (h.loading) return <Skeleton h={320} />;
  if (h.error) return <Notice tone="bad">{h.error}</Notice>;
  if (h.data?.empty || !h.data?.home) return <NoData c={c} />;
  const home = h.data.home, g = home.glance, tally = h.data.mode === 'tally';
  const months = a?.owner?.months;
  const lost = g.profitPerMonth < 0;
  const link = (key: string) => () => { window.location.hash = `#/c/${c.id}/${key}`; };
  const t = home.trend;
  const n = t.months.length;
  const barData = t.sales.map((v: number, i: number) => ({ value: v, itemStyle: t.complete[i] ? { color: '#c7d3e0' } : { color: '#e6ecf2', borderColor: '#c7d3e0', borderType: 'dashed', borderWidth: 1 } }));
  const trend = {
    legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 8, textStyle: { color: '#5d6b82' } },
    tooltip: { trigger: 'axis', formatter: (p: any[]) => { const i = p[0].dataIndex; return `<b>${monthLabel(t.months[i])}${t.complete[i] ? '' : ' · month in progress'}</b><br/>Sales ${inr(t.sales[i])}<br/>Profit ${inr(t.profit[i])}`; } },
    xAxis: { type: 'category', data: t.months.map(monthLabel), axisLabel: { color: '#5d6b82', fontSize: 11.5, hideOverlap: true } },
    series: [
      { name: 'Sales', type: 'bar', data: barData, barMaxWidth: 26, itemStyle: { borderRadius: [4, 4, 0, 0] } },
      { name: 'Profit', type: 'line', data: t.profit.map((v: number, i: number) => ({ value: v, symbol: t.complete[i] ? 'circle' : 'emptyCircle' })), symbolSize: 7, lineStyle: { width: 2.5, color: COLORS.brand }, itemStyle: { color: COLORS.brand },
        markLine: { silent: true, symbol: 'none', lineStyle: { color: '#8794a8', type: 'dashed' }, label: { color: '#5d6b82' }, data: [{ yAxis: 0 }] } }
    ]
  };
  const o = home.outlook, hasBand = o.months?.length > 0;
  const band = hasBand ? {
    legend: { show: false }, tooltip: { trigger: 'axis', formatter: (p: any[]) => { const i = p[0].dataIndex; return `<b>${monthLabel(o.months[i])}</b> <span style="color:#1a5fb4">forecast</span><br/>Likely profit ${inr(o.profit.mid[i])}<br/>Range ${inr(o.profit.low[i])} to ${inr(o.profit.high[i])}`; } },
    xAxis: { type: 'category', data: o.months.map(monthLabel), axisLabel: { color: '#5d6b82', fontSize: 11.5, hideOverlap: true } },
    series: [
      { type: 'line', data: o.profit.low, stack: 'b', symbol: 'none', lineStyle: { opacity: 0 }, silent: true },
      { type: 'line', data: o.profit.high.map((hv: number, i: number) => hv - o.profit.low[i]), stack: 'b', symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: '#d9e8fb' }, silent: true },
      { type: 'line', data: o.profit.mid, symbol: 'none', lineStyle: { width: 2.5, type: 'dashed', color: '#1a5fb4' },
        markLine: { silent: true, symbol: 'none', lineStyle: { color: '#8794a8', type: 'dashed' }, label: { show: false }, data: [{ yAxis: 0 }] } }
    ]
  } : null;
  const ep = o.expectedProfit;
  return <Page title="Home" sub={tally ? `Books from ${dateLabel(a.from)} to ${dateLabel(a.to)}` : home.periodLabel}>
    <section>
      <p className="hero">{months ? `Over the last ${Math.round(months)} months` : 'In your latest period'} you sold <b>{inr(g.salesPerMonth)}</b> a month and {lost ? <>lost <b className="neg">{inr(-g.profitPerMonth)}</b></> : <>kept <b className="pos">{inr(g.profitPerMonth)}</b> as profit</>}{lost ? ' a month.' : '.'}</p>
      {home.caveats?.length > 0 && <p className="hero-sub">{home.caveats[0]}</p>}
    </section>

    <Strip cols={3}>
      <Fig label="Sales a month" value={inr(g.salesPerMonth)} onClick={tally ? () => trace.figure('revenue', 'Sales') : undefined} sub={tally ? 'Click to see the sales ledgers' : undefined} />
      <Fig label="Profit a month" value={inr(g.profitPerMonth)} tone={lost ? 'bad' : ''} onClick={link('costs')} sub="After all costs and tax" />
      <Fig label="Cash and bank" value={inr(g.cash)} onClick={tally ? () => trace.figure('cash', 'Cash and bank') : undefined} sub="Balance today" />
      <Fig label="Sales needed to cover costs" value={g.breakEvenSales != null ? `${inr(g.breakEvenSales)} a month` : '—'} tone={g.marginOfSafety != null && g.marginOfSafety < 0 ? 'bad' : ''} onClick={link('costs')}
        sub={g.breakEvenSales == null ? 'Sales leave nothing after variable costs' : g.breakEvenDay != null ? `You reach it around day ${g.breakEvenDay} of the month` : 'Not reached at the current sales rate'} />
      <Fig label="Days to collect" value={g.daysToCollect != null ? `${g.daysToCollect} days` : '—'} onClick={tally ? link('customers') : undefined} sub="How long customers take to pay" />
      <Fig label="Your goal" value={g.goal ? `${Math.round(g.goal.progress * 100)}%` : 'None yet'} onClick={tally ? link('goals') : undefined} sub={g.goal ? g.goal.title : 'Set one in My Goals'} badge={g.goal ? undefined : undefined} />
    </Strip>
    {g.goal && <div style={{ marginTop: -14 }}><Progress value={g.goal.progress} /></div>}

    <Panel title="Where each ₹100 of sales goes" sub={tally ? `Over ${Math.round(months)} months. Every rupee is either a cost that moves with sales, a cost that stays, tax, or yours.` : undefined}>
      <Waffle parts={home.per100.filter((p: any) => p.kind !== 'other').map((p: any) => ({ label: p.label, value: p.value, kind: p.kind }))} />
      <How><p><b>Variable costs</b> usually rise and fall with sales, such as materials and sales commission. <b>Fixed costs</b> carry on regardless, such as rent, salaries and loan interest. What is left after both, and after tax, is profit.</p><p>Contribution is sales minus variable costs: what is left to pay the fixed costs.{a?.owner?.otherIncome > 0 ? ' Other income is added before tax.' : ''}</p></How>
    </Panel>

    <Panel title="Sales and profit by month" sub="Dashed bars and hollow points are the month still in progress, so don’t compare them with full months.">
      <Chart height={280} option={trend} label="Monthly sales as bars and profit as a line" />
    </Panel>

    <div className="split2">
      <Panel title="What changed">
        <ul className="say">{home.changed.map((x: any, i: number) => <li key={i} className={x.tone}><span className="mk" /><span>{x.text}</span></li>)}</ul>
        <How title="How is this worked out?"><p>These sentences are written by rules from your numbers, not by AI. They compare complete months only, and describe what moved without claiming why.</p></How>
      </Panel>
      <Panel title="What needs attention" sub={home.attention.length ? 'The most important, at most three.' : undefined}>
        {home.attention.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing stands out right now.</p> :
          <div className="attn">{home.attention.map((x: any) => <a key={x.id} href={`#/c/${c.id}/${GO[x.area] ?? 'costs'}`}>
            <span className={`bar2 ${x.severity}`} /><div><h3>{x.title}</h3><p>{x.detail}</p>{x.action && <p className="do">{x.action}</p>}</div>
            <span className="muted small" style={{ whiteSpace: 'nowrap' }}>{x.impact > 0 ? `≈ ${inr(x.impact)} a year` : ''}</span></a>)}</div>}
      </Panel>
    </div>

    <Panel title={<>What lies ahead <Fcst /></>} sub={o.summary}>
      <div className="strip" style={{ ['--cols' as any]: 3, marginBottom: 14 }}>
        <Fig label="Expected profit, next 12 months" value={ep ? inr(ep.mid) : '—'} sub={ep ? `Likely range ${inr(ep.low)} to ${inr(ep.high)}` : 'Needs more history'} />
        <Fig label="Lowest expected cash" value={o.lowestCash != null ? inr(o.lowestCash) : '—'} tone={o.lowestCash != null && o.lowestCash < 0 ? 'bad' : ''} sub={o.lowestWeek ? `Around week ${o.lowestWeek} of 13` : undefined} />
        <Fig label="Possible funding gap" value={o.fundingGap > 0 ? inr(o.fundingGap) : 'None'} tone={o.fundingGap > 0 ? 'bad' : 'good'} sub={o.conservativeLowestCash != null ? `If customers pay slower, cash could dip to ${inr(o.conservativeLowestCash)}` : undefined} />
      </div>
      {band && <Chart height={220} option={band} label="Expected monthly profit with a likely range" />}
      <How title="What is this based on?"><ul style={{ margin: 0, paddingLeft: 18 }}>{o.assumptions.map((s: string) => <li key={s}>{s}</li>)}</ul></How>
    </Panel>

    {home.caveats?.length > 0 && <div className="caveats">{home.caveats.map((x: string) => <p key={x} className="sub"><Est>Note</Est> {x}</p>)}</div>}
  </Page>;
}
