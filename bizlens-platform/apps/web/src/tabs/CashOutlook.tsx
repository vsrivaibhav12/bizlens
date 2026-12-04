import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Chart, COLORS } from '../chart';
import { dateLabel, inr, parseNum, typeInr } from '../fmt';
import { Fig, Panel, QuestionPage, Skeleton, Strip } from '../kit';
import { useTrace } from '../ui';

export function CashOutlook({ c, a, story, reload }: TabProps) {
  const s = story?.cash, trace = useTrace();
  if (!s) return <Skeleton h={320} />;
  const c13 = a.cash13, ln = a.loan, rw = a.runway, o = a.owner;
  const line = s.cash ? {
    grid: { left: 4, right: 24, top: 28, bottom: 4, containLabel: true },
    tooltip: { trigger: 'axis', valueFormatter: (v: any) => inr(v) },
    xAxis: { type: 'category', data: s.cash.weeks.map((w) => `Week ${w.week}`), axisLabel: { color: '#5d6b82', hideOverlap: true } },
    series: [{
      type: 'line', data: s.cash.weeks.map((w) => w.closing), symbol: 'none', lineStyle: { width: 2.5, color: COLORS.var },
      markLine: { silent: true, symbol: 'none', lineStyle: { color: '#8794a8', type: 'dashed' }, label: { show: false }, data: [{ yAxis: 0 }] },
      markPoint: { symbol: 'circle', symbolSize: 10, itemStyle: { color: s.cash.minCash < 0 ? COLORS.red : COLORS.brand }, label: { show: true, position: 'top', color: '#121a2a', formatter: (p: any) => `Lowest ${inr(p.value)}` }, data: [{ type: 'min' }] }
    }]
  } : null;
  return <QuestionPage s={s}
    figures={<Strip cols={2} className="lead-first">
      <Fig label="Lowest cash, next 13 weeks" value={inr(c13.minCash)} tone={c13.minCash < 0 ? 'bad' : ''} sub={c13.minWeek === 0 ? 'today, cash only rises' : `in week ${c13.minWeek}`} />
      <Fig label="Cash and bank" value={inr(rw.cash)} onClick={() => trace.figure('cash', 'Cash and bank')} sub={`as of ${dateLabel(c13.asOf)}`} />
      <Fig label="Loan payment cover" value={ln.value != null ? `${ln.value.toFixed(1)}×` : 'No loan'} tone={ln.value != null && ln.value < 1.25 ? 'warn' : ''} sub={ln.value != null ? `Earnings ${inr(ln.earnings)} vs payments ${inr(ln.obligations)}` : undefined} />
    </Strip>}
    chart={line ? <><h3 className="chart-t">Cash at week end</h3><p className="sub chart-n">Expected cash after collections and payments, week by week.</p><Chart height={280} option={line} label="Expected cash at the end of each of the next 13 weeks" /></> : undefined}>
    {c13.topCollectionRisks.length > 0 && <Panel flush title="Money you expect but may not get on time">
      <div className="scroll"><table className="dt"><thead><tr><th>Customer</th><th className="r">Amount</th><th>Expected</th></tr></thead><tbody>
        {c13.topCollectionRisks.slice(0, 5).map((r: any) => <tr key={r.customer} onClick={() => trace.ledger(r.customer)}><td className="nm">{r.customer}</td><td className="r">{inr(r.amount)}</td><td>{dateLabel(r.expected)}</td></tr>)}
      </tbody></table></div>
    </Panel>}
    <OwnerInputs c={c} a={a} reload={reload} />
    {o.stockEstimated && <p className="sub">Monthly stock movement is estimated from stock vouchers.</p>}
  </QuestionPage>;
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
  return <Panel title="Things only you know" sub={`Tally cannot tell us these. ${a.loan.principalSource === 'inferred' ? 'Until you add them, BizLens infers loan repayments from the balance movement.' : 'Your figures are being used.'}`}>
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
