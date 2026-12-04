import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Chart, COLORS } from '../chart';
import { inr, monthLabel } from '../fmt';
import { Fig, Progress, QuestionPage, Skeleton, Strip } from '../kit';
import { Notice, useLoad, useTrace } from '../ui';
import { NoData } from '../pages/Workspace';

export function Home({ c, story, reload }: TabProps) {
  void reload;
  const h = useLoad<any>(() => api(`/api/companies/${c.id}/home`), [c.id, c.last_sync_at, c.data_version]);
  const trace = useTrace();
  if (h.loading) return <Skeleton h={320} />;
  if (h.error) return <Notice tone="bad">{h.error}</Notice>;
  if (h.data?.empty || !h.data?.home) return <NoData c={c} />;
  const s = story?.home;
  if (!s) return <Skeleton h={320} />;
  const home = h.data.home, g = home.glance, tally = h.data.mode === 'tally';
  const t = home.trend;
  const complete = t.complete.filter(Boolean).length;
  const trend = {
    grid: { left: 4, right: 64, top: 12, bottom: 4, containLabel: true },
    tooltip: { trigger: 'axis', formatter: (p: any[]) => { const i = p[0].dataIndex; return `<b>${monthLabel(t.months[i])}${t.complete[i] ? '' : ' (month in progress)'}</b><br/>Sales ${inr(t.sales[i])}<br/>Profit ${inr(t.profit[i])}`; } },
    xAxis: { type: 'category', data: t.months.map(monthLabel), axisLabel: { color: '#5d6b82', fontSize: 11.5, hideOverlap: true } },
    series: [
      { name: 'Sales', type: 'line', data: t.sales, symbol: 'none', lineStyle: { width: 2.5, color: COLORS.grey }, endLabel: { show: true, formatter: 'Sales', color: '#5d6b82' } },
      { name: 'Profit', type: 'line', data: t.profit, symbol: 'none', lineStyle: { width: 2.5, color: COLORS.brand }, endLabel: { show: true, formatter: 'Profit', color: COLORS.brand },
        markLine: { silent: true, symbol: 'none', lineStyle: { color: '#8794a8', type: 'dashed' }, label: { show: false }, data: [{ yAxis: 0 }] } }
    ]
  };
  return <QuestionPage s={s}
    figures={<>
      <Strip cols={2} className="lead-first">
        <Fig label="Profit" value={inr(g.profitPerMonth)} sub="a month, after all costs and tax" tone={g.profitPerMonth < 0 ? 'bad' : ''} />
        <Fig label="Sales" value={inr(g.salesPerMonth)} sub="a month" onClick={tally ? () => trace.figure('revenue', 'Sales') : undefined} />
        <Fig label="Cash and bank" value={inr(g.cash)} sub="balance today" onClick={tally ? () => trace.figure('cash', 'Cash and bank') : undefined} />
      </Strip>
      {g.goal && <div className="goal-line"><span className="muted">Your goal: {g.goal.title}</span><Progress value={g.goal.progress} /></div>}
    </>}
    chart={complete >= 4 ? <><h3 className="chart-t">Sales and profit by month</h3><p className="sub chart-n">Grey is sales, green is profit. The dashed line is zero.</p><Chart height={260} option={trend} label="Monthly sales and profit" /></> : undefined} />;
}
