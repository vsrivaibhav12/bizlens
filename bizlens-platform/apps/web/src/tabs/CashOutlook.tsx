import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Chart, COLORS, waterfall } from '../chart';
import { dateLabel, inr, monthLabel, parseNum, typeInr } from '../fmt';
import { Est, Fcst, Fig, How, Page, Panel, Strip, Tabs } from '../kit';
import { Notice, useTrace } from '../ui';

export function CashOutlook({ c, a, reload }: TabProps) {
  const [view, setView] = useState<'weeks' | 'months'>('weeks');
  const b = a.bridge, c13 = a.cash13, f = a.forecast, ln = a.loan, rw = a.runway, o = a.owner, trace = useTrace();
  const steps = b.steps.map((s: any) => ({ name: s.label, value: s.amount, total: s.kind === 'start' || s.kind === 'end', color: s.kind === 'start' || s.kind === 'end' ? COLORS.grey : s.kind === 'profit' ? COLORS.profit : s.amount >= 0 ? COLORS.brand : COLORS.fix }));
  const wk = c13.weeks, cons = c13.conservative;
  const wkChart = {
    legend: { top: 0, right: 0, itemWidth: 14, itemHeight: 8 }, tooltip: { trigger: 'axis', valueFormatter: (v: any) => inr(v) },
    xAxis: { type: 'category', data: wk.map((w: any) => `W${w.week}`), axisLabel: { color: '#5d6b82' } },
    series: [
      { name: 'Expected', type: 'line', data: wk.map((w: any) => w.closing), symbol: 'circle', symbolSize: 5, lineStyle: { width: 2.5, type: 'dashed', color: COLORS.var }, itemStyle: { color: COLORS.var }, markLine: { silent: true, symbol: 'none', lineStyle: { color: COLORS.red }, label: { formatter: 'No cash' }, data: [{ yAxis: 0 }] } },
      ...(cons ? [{ name: 'If things go worse', type: 'line', data: cons.weeks.map((w: any) => w.closing), symbol: 'none', lineStyle: { width: 2, type: 'dotted', color: COLORS.fix }, itemStyle: { color: COLORS.fix } }] : [])
    ]
  };
  const mo = f.months;
  const moChart = {
    legend: { show: false }, tooltip: { trigger: 'axis', formatter: (p: any[]) => { const i = p[0].dataIndex; return `<b>${monthLabel(mo[i])}</b> <span style="color:#1a5fb4">forecast</span><br/>Sales ${inr(f.sales.point[i])} (${inr(f.sales.low[i])} to ${inr(f.sales.high[i])})<br/>Profit ${inr(f.profit.point[i])}`; } },
    xAxis: { type: 'category', data: mo.map(monthLabel), axisLabel: { color: '#5d6b82', hideOverlap: true } },
    series: [
      { type: 'line', data: f.sales.low, stack: 'b', symbol: 'none', lineStyle: { opacity: 0 }, silent: true },
      { type: 'line', data: f.sales.high.map((h: number, i: number) => h - f.sales.low[i]), stack: 'b', symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: '#d9e8fb' }, silent: true },
      { name: 'Sales', type: 'line', data: f.sales.point, symbol: 'none', lineStyle: { width: 2.4, type: 'dashed', color: COLORS.var } },
      { name: 'Profit', type: 'line', data: f.profit.point, symbol: 'none', lineStyle: { width: 2.4, type: 'dashed', color: COLORS.profit } }
    ]
  };
  const short = c13.firstShortfallWeek;
  return <Page title="Cash & Outlook" sub="Where your profit went, what the next 13 weeks look like, and how far a year of trading could take you.">
    <Strip cols={4}>
      <Fig label="Cash and bank" value={inr(rw.cash)} onClick={() => trace.figure('cash', 'Cash and bank')} sub={`as of ${dateLabel(c13.asOf)}`} />
      <Fig label="Lowest cash, next 13 weeks" value={inr(c13.minCash)} tone={c13.minCash < 0 ? 'bad' : ''} sub={`in week ${c13.minWeek}`} badge={<Fcst />} />
      <Fig label="If sales stopped" value={rw.months != null ? `${rw.months.toFixed(1)} months` : '—'} sub={`Cash covers fixed costs and loan payments of ${inr(rw.committedPerMonth)} a month`} />
      <Fig label="Loan payment cover" value={ln.value != null ? `${ln.value.toFixed(1)}×` : 'No loan'} tone={ln.value != null && ln.value < 1.25 ? 'warn' : ''} sub={ln.value != null ? `Earnings ${inr(ln.earnings)} vs payments ${inr(ln.obligations)}` : undefined} />
    </Strip>
    {short != null && <Notice tone="bad">On the expected path, cash runs out in week {short}. Look at who owes you and which payments can move.</Notice>}
    <Panel title="Where did your profit go?" sub={b.headline}>
      <Chart height={300} option={waterfall(steps)} label="Profit to change in cash" />
      <How><p>Profit is not cash. Money owed by customers, stock bought, equipment, loan repayments and withdrawals all move cash without touching profit. This bridge goes from profit to the actual change in your bank balance using your opening and closing balance sheets.</p>{Math.abs(b.residual) > 1 && <p>Unexplained difference: {inr(b.residual)}.</p>}</How>
    </Panel>
    <Panel title="What lies ahead" sub={view === 'weeks' ? 'Cash week by week. The dotted line assumes slower payers, lower collection odds and 10% lower sales.' : 'Sales and profit for the next 12 months with the likely range.'} right={<Tabs value={view} onChange={setView} options={[['weeks', 'Next 13 weeks'], ['months', 'Next 12 months']]} />}>
      <div className="row wrap" style={{ marginBottom: 8 }}><Fcst /><span className="sub">Forecasts are not recorded figures.</span></div>
      {view === 'weeks' ? <>
        <Chart height={290} option={wkChart} label="Weekly closing cash, expected and worse case" />
        {cons && <p className="sub">Worse case: lowest cash {inr(cons.minCash)} in week {cons.minWeek}{cons.firstShortfallWeek ? `; cash runs out in week ${cons.firstShortfallWeek}` : '; it stays above zero'}.</p>}
        {c13.topCollectionRisks.length > 0 && <><h4>Money you expect but may not get on time</h4><table className="dt plainrows"><tbody>{c13.topCollectionRisks.slice(0, 5).map((r: any) => <tr key={r.customer} onClick={() => { window.location.hash = `#/c/${c.id}/customers`; }}><td className="nm">{r.customer}</td><td className="r">{inr(r.amount)}</td><td>{Math.round(r.probability * 100)}% likely by {dateLabel(r.expected)}</td></tr>)}</tbody></table></>}
        <How title="What is this based on?"><ul>{c13.assumptions.map((x: string) => <li key={x}>{x}</li>)}</ul><p>{c13.collectionBasis.usedDefault ? 'Collection odds use a stated default because there is not enough payment history yet.' : 'Collection odds come from how your own customers have paid in the past.'}</p></How>
      </> : <>
        <Chart height={290} option={moChart} label="Twelve month sales and profit outlook" />
        <p className="sub">Next 12 months: sales about <b>{inr(f.annualSales)}</b>, profit about <b>{inr(f.annualProfit)}</b>. {f.sales.method}.</p>
        {f.runRate?.message && <p className="sub">{f.runRate.message}</p>}
      </>}
    </Panel>
    <OwnerInputs c={c} a={a} reload={reload} />
    {o.stockEstimated && <p className="sub"><Est /> Monthly stock movement is estimated from stock vouchers; period totals use Tally's actual stock.</p>}
  </Page>;
}

function OwnerInputs({ c, a, reload }: { c: any; a: any; reload: () => void }) {
  const cur = c.settings?.owner ?? {};
  const [v, setV] = useState({ principalPerMonth: typeInr(String(cur.principalPerMonth ?? '')), committedPerMonth: typeInr(String(cur.committedPerMonth ?? '')), drawingsPerMonth: typeInr(String(cur.drawingsPerMonth ?? '')), financingRate: cur.financingRate != null ? String(Math.round(cur.financingRate * 1000) / 10) : '' });
  const [capex, setCapex] = useState<{ week: string; amount: string; label: string }[]>((cur.plannedCapex ?? []).map((x: any) => ({ week: String(x.week), amount: typeInr(String(x.amount)), label: x.label ?? '' })));
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const save = async () => {
    setBusy(true); setMsg('');
    const m = (k: 'principalPerMonth' | 'committedPerMonth' | 'drawingsPerMonth') => (v[k] ? parseNum(v[k]) : null);
    try {
      await api(`/api/companies/${c.id}/owner-inputs`, { method: 'PUT', body: { principalPerMonth: m('principalPerMonth'), committedPerMonth: m('committedPerMonth'), drawingsPerMonth: m('drawingsPerMonth'), financingRate: v.financingRate ? Number(v.financingRate) / 100 : null, plannedCapex: capex.filter((x) => parseNum(x.amount) > 0).map((x) => ({ week: Number(x.week) || 1, amount: parseNum(x.amount), label: x.label })) } });
      setMsg('Saved. Figures updated.'); reload();
    } catch (e: any) { setMsg(e.message); } finally { setBusy(false); }
  };
  const f = (k: 'principalPerMonth' | 'committedPerMonth' | 'drawingsPerMonth', label: string, hint: string) => <label className="f">{label}<input inputMode="numeric" value={v[k]} onChange={(e) => setV({ ...v, [k]: typeInr(e.target.value) })} placeholder={hint} /></label>;
  const setRow = (i: number, k: 'week' | 'amount' | 'label', val: string) => setCapex(capex.map((x, j) => (j === i ? { ...x, [k]: k === 'amount' ? typeInr(val) : val } : x)));
  return <Panel title="Numbers only you know" sub={`Tally cannot tell us these. ${a.loan.principalSource === 'inferred' ? 'Until you add them, BizLens infers loan repayments from the balance movement.' : 'Your figures are being used.'}`}>
    <div className="grid g3">{f('principalPerMonth', 'Loan principal repaid a month (₹)', `inferred: ${inr(a.loan.principalPerMonth)}`)}{f('committedPerMonth', 'Other fixed payments a month (₹)', 'e.g. rent paid in advance')}{f('drawingsPerMonth', 'Money you take out a month (₹)', 'drawings, dividends')}
      <label className="f">What borrowing costs you (% a year)<input inputMode="decimal" value={v.financingRate} onChange={(e) => setV({ ...v, financingRate: e.target.value })} placeholder="used for the cost of waiting on customers" /></label></div>
    <h4 style={{ marginBottom: 6 }}>Planned purchases</h4>
    <p className="sub" style={{ margin: '0 0 8px' }}>Equipment or other big payments you expect in the next 13 weeks. They show up in the cash outlook.</p>
    {capex.map((x, i) => <div key={i} className="grid g3" style={{ marginBottom: 8 }}>
      <label className="f">What for<input value={x.label} onChange={(e) => setRow(i, 'label', e.target.value)} /></label>
      <label className="f">Amount (₹)<input inputMode="numeric" value={x.amount} onChange={(e) => setRow(i, 'amount', e.target.value)} /></label>
      <label className="f">In week (1 to 13)<span className="row"><input style={{ width: 80 }} inputMode="numeric" value={x.week} onChange={(e) => setRow(i, 'week', e.target.value)} /><button className="btn small" onClick={() => setCapex(capex.filter((_, j) => j !== i))}>Remove</button></span></label>
    </div>)}
    <button className="btn small" onClick={() => setCapex([...capex, { week: '4', amount: '', label: '' }])}>Add a planned purchase</button>
    <div className="row" style={{ marginTop: 14 }}><button className="btn primary" disabled={busy} onClick={save}>Save</button>{msg && <span className="sub">{msg}</span>}</div>
  </Panel>;
}
