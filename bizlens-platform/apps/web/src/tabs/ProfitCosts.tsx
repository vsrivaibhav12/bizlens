import { useMemo, useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Chart, COLORS, waterfall } from '../chart';
import { inr, monthLabel, pct } from '../fmt';
import { Est, Fig, How, Page, Panel, Spark, Strip, Tag } from '../kit';
import { Notice, useTrace } from '../ui';

const tagLabel: Record<string, string> = { interest: 'Loan interest', noncash: 'No cash payment', tax: 'Tax', oneoff: 'One-off', ignore: 'Left out' };

export function ProfitCosts({ c, a, reload, staff }: TabProps) {
  const o = a.owner, om = a.ownerMonthly, trace = useTrace();
  const pm = (v: number) => v / o.months;
  const steps = [
    { name: 'Sales', value: o.sales, color: COLORS.grey, total: true },
    { name: 'Variable costs', value: -o.variable, color: COLORS.var },
    { name: 'Contribution', value: o.contribution, color: COLORS.brand, total: true },
    { name: 'Fixed costs', value: -o.fixed, color: COLORS.fix },
    ...(o.otherIncome ? [{ name: 'Other income', value: o.otherIncome, color: COLORS.other }] : []),
    ...(o.tax ? [{ name: 'Tax', value: -o.tax, color: COLORS.tax }] : []),
    { name: 'Profit', value: o.profit, color: o.profit >= 0 ? COLORS.profit : COLORS.red, total: true }
  ];
  const lastIdx = om.months.length - 1;
  const be = o.breakEven;
  const beChart = useMemo(() => ({
    legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 8 }, xAxis: { type: 'category', data: om.months.map(monthLabel), axisLabel: { color: '#5d6b82', fontSize: 11.5, hideOverlap: true } },
    tooltip: { trigger: 'axis', formatter: (p: any[]) => { const i = p[0].dataIndex; return `<b>${monthLabel(om.months[i])}${om.complete[i] ? '' : ' · in progress'}</b><br/>Sales ${inr(om.sales[i])}<br/>Contribution ${inr(om.contribution[i])}<br/>Fixed costs ${inr(om.fixed[i])}`; } },
    series: [
      { name: 'Sales', type: 'bar', barMaxWidth: 26, data: om.sales.map((v: number, i: number) => ({ value: v, itemStyle: om.complete[i] ? { color: '#c7d3e0' } : { color: '#e6ecf2', borderColor: '#c7d3e0', borderType: 'dashed', borderWidth: 1 } })), itemStyle: { borderRadius: [4, 4, 0, 0] } },
      ...(be.salesPerMonth ? [{ name: 'Sales needed to cover costs', type: 'line', data: om.months.map(() => be.salesPerMonth), symbol: 'none', lineStyle: { width: 2, color: COLORS.fix, type: 'dashed' }, itemStyle: { color: COLORS.fix } }] : [])
    ]
  }), [om, be.salesPerMonth]);
  const costChart = {
    legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 8 }, xAxis: { type: 'category', data: om.months.map(monthLabel), axisLabel: { color: '#5d6b82', fontSize: 11.5, hideOverlap: true } },
    tooltip: { trigger: 'axis', formatter: (p: any[]) => { const i = p[0].dataIndex; return `<b>${monthLabel(om.months[i])}${om.complete[i] ? '' : ' · in progress'}</b><br/>Variable ${inr(om.variable[i])}<br/>Fixed ${inr(om.fixed[i])}<br/>Total ${inr(om.variable[i] + om.fixed[i])}`; } },
    series: [
      { name: 'Variable costs', type: 'bar', stack: 'c', data: om.variable, barMaxWidth: 28, itemStyle: { color: COLORS.var, borderColor: '#fff', borderWidth: 1 } },
      { name: 'Fixed costs', type: 'bar', stack: 'c', data: om.fixed, barMaxWidth: 28, itemStyle: { color: COLORS.fix, borderColor: '#fff', borderWidth: 1, borderRadius: [4, 4, 0, 0] } }
    ]
  };
  const ratio = om.months.map((_: string, i: number) => (om.sales[i] > 0 ? ((om.variable[i] + om.fixed[i]) / om.sales[i]) * 100 : null));
  const ratioChart = {
    xAxis: { type: 'category', data: om.months.map(monthLabel), axisLabel: { color: '#5d6b82', fontSize: 11.5, hideOverlap: true } }, yAxis: { type: 'value', axisLabel: { formatter: (v: number) => `${v}%`, color: '#5d6b82' }, scale: true },
    tooltip: { trigger: 'axis', valueFormatter: (v: any) => (typeof v === 'number' ? `${v.toFixed(0)}%` : v) },
    series: [{ type: 'line', data: ratio, symbol: 'circle', symbolSize: 6, lineStyle: { width: 2.2, color: COLORS.ink }, itemStyle: { color: COLORS.ink }, markLine: { silent: true, symbol: 'none', label: { formatter: '100% = break-even' }, lineStyle: { color: '#8794a8', type: 'dashed' }, data: [{ yAxis: 100 }] } }]
  };
  void lastIdx;
  const growth = (ledger: string) => {
    const s: number[] = om.ledgerSeries[ledger]; if (!s) return null;
    const idx = om.months.map((_: string, i: number) => i).filter((i: number) => om.complete[i]);
    if (idx.length < 6) return null;
    const cur = idx.slice(-3).reduce((t: number, i: number) => t + s[i], 0), prev = idx.slice(-6, -3).reduce((t: number, i: number) => t + s[i], 0);
    const sc = idx.slice(-3).reduce((t: number, i: number) => t + om.sales[i], 0), sp = idx.slice(-6, -3).reduce((t: number, i: number) => t + om.sales[i], 0);
    if (prev <= 0 || sp <= 0) return null;
    return { cost: cur / prev - 1, sales: sc / sp - 1 };
  };
  return <Page title="Profit & Costs" sub="What you sell, what it costs, and what is left. Every cost is either one that moves with sales or one that stays.">
    <Strip cols={5}>
      <Fig label="Sales" value={inr(pm(o.sales))} sub="a month" onClick={() => trace.figure('revenue', 'Sales')} />
      <Fig label="Variable costs" value={inr(pm(o.variable))} sub={`${Math.round(o.per100.variable)}% of sales`} />
      <Fig label="Contribution" value={inr(pm(o.contribution))} sub={`${pct(o.contributionMargin, 0)} of sales is left to pay fixed costs`} />
      <Fig label="Fixed costs" value={inr(pm(o.fixed))} sub={`${Math.round(o.per100.fixed)}% of sales`} />
      <Fig label="Profit" value={inr(pm(o.profit))} tone={o.profit < 0 ? 'bad' : ''} sub={`${pct(o.profitMargin, 0)} of sales, after tax`} />
    </Strip>

    <Panel title="From sales to profit" sub={`Everything over the last ${Math.round(o.months)} months. Total costs are variable plus fixed: ${inr(o.totalCosts)}.`}>
      <Chart height={300} option={waterfall(steps)} label="Sales, minus variable costs, equals contribution; minus fixed costs plus other income minus tax equals profit" onClick={(p) => p.dataIndex === 0 && trace.figure('revenue', 'Sales')} />
      <How>
        <p><code>Sales − Variable costs = Contribution</code></p><p><code>Contribution − Fixed costs + Other income − Tax = Profit</code></p>
        <p>Interest ({inr(o.interest)}) and costs with no cash payment such as depreciation ({inr(o.nonCash)}) sit inside fixed costs, so total costs always add up. They are tagged so loan cover and cash figures can use them.</p>
        <p>Cash profit (profit plus costs with no cash payment) is {inr(o.cashProfit)}. It is not the same as the change in cash: customer dues, stock, equipment and loan repayments are explained under Cash &amp; Outlook.</p>
      </How>
    </Panel>

    <Panel title="Sales needed to cover costs" sub={be.salesPerMonth ? `You need about ${inr(be.salesPerMonth)} of sales a month to cover all costs.${be.dayReached ? ` At the recent rate you reach that around day ${be.dayReached}.` : ' At the recent rate you do not reach it.'}` : 'Sales currently leave nothing after variable costs.'}>
      <div className="strip" style={{ ['--cols' as any]: 3, marginBottom: 14 }}>
        <Fig label="Needed to cover all costs" value={be.salesPerMonth ? inr(be.salesPerMonth) : '—'} sub="a month" />
        <Fig label="Needed to cover cash costs" value={be.cashSalesPerMonth ? inr(be.cashSalesPerMonth) : '—'} sub={o.nonCash > 0 ? `Lower because ${inr(pm(o.nonCash))} a month needs no cash payment` : 'a month'} />
        <Fig label="Room before you stop covering costs" value={be.marginOfSafety != null ? (be.marginOfSafety >= 0 ? `${Math.round(be.marginOfSafety * 100)}%` : `${Math.abs(Math.round(be.marginOfSafety * 100))}% short`) : '—'} tone={be.marginOfSafety != null && be.marginOfSafety < 0 ? 'bad' : ''} sub="Sales could fall this far" />
      </div>
      <Chart height={240} option={beChart} label="Monthly sales against the sales needed to cover costs" />
      {be.unconfirmedShare > 0.05 && <Notice tone="warn">{Math.round(be.unconfirmedShare * 100)}% of your costs are still a guess between fixed and variable, and this number depends on that split. {be.sensitivity.length > 0 && <>The guesses that matter most: {be.sensitivity.slice(0, 3).map((s: any) => `${s.ledger}${s.delta != null ? ` (could move it by ${inr(Math.abs(s.delta))})` : ''}`).join(', ')}. Confirm them below.</>}</Notice>}
      <How><p>Sales needed = fixed costs per month ÷ contribution margin. Contribution margin is contribution ÷ sales ({pct(o.contributionMargin, 1)}). Cash version: the same, leaving out fixed costs that need no cash payment.</p></How>
    </Panel>

    <div className="split2">
      <Panel title="Costs month by month" sub="Variable and fixed costs always add up to total costs.">
        <Chart height={250} option={costChart} label="Monthly variable and fixed costs" />
      </Panel>
      <Panel title="Total costs as a share of sales" sub="Above 100% means costs were higher than sales that month.">
        <Chart height={250} option={ratioChart} label="Total costs as a percentage of sales by month" />
      </Panel>
    </div>
    {om.unevenMonths.length > 0 && <Notice tone="warn">Some costs ({o.lumpy.map((l: any) => l.ledger).slice(0, 3).join(', ')}) are posted in one lump, in {om.unevenMonths.map(monthLabel).join(', ')}. Monthly profit can look uneven for that reason; the full-period figures are reliable. {om.stockEstimated ? 'Monthly stock movement is estimated.' : ''}</Notice>}

    <Panel flush title="Biggest cost drivers" sub="Click a cost to see every voucher behind it.">
      <div className="scroll"><table className="dt"><thead><tr><th>Cost</th><th>Behaves as</th><th className="r">A month</th><th className="r">% of sales</th><th>Trend</th><th>Versus sales</th></tr></thead><tbody>
        {o.lines.slice(0, 15).map((l: any) => { const g = growth(l.ledger); const fast = g && g.cost > Math.max(0.1, g.sales + 0.1);
          return <tr key={l.ledger} onClick={() => trace.ledger(l.ledger)}>
            <td className="nm">{l.ledger}<span className="sm">{l.tags.map((t: string) => tagLabel[t]).filter(Boolean).join(' · ') || (l.source === 'manual' ? 'Confirmed by you' : '')}</span></td>
            <td>{l.bucket === 'variable' ? (l.variable < l.amount - 1 ? <Tag tone="var">Partly variable</Tag> : <Tag tone="var">Variable</Tag>) : <Tag tone="fix">Fixed</Tag>}{l.source === 'auto' && l.confidence < 0.8 && <> <Est title="BizLens guessed this from how the cost behaved. Confirm it below.">Guess</Est></>}</td>
            <td className="r">{inr(pm(l.amount))}</td><td className="r">{o.sales > 0 ? `${((l.amount / o.sales) * 100).toFixed(1)}%` : '—'}</td>
            <td><Spark data={om.ledgerSeries[l.ledger] ?? []} dashLast={!om.complete[lastIdx]} color="#5d6b82" /></td>
            <td>{g ? (fast ? <Tag tone="warn">Up {Math.round(g.cost * 100)}% vs sales {g.sales >= 0 ? '+' : ''}{Math.round(g.sales * 100)}%</Tag> : <span className="muted small">{g.cost >= 0 ? '+' : ''}{Math.round(g.cost * 100)}% vs sales {g.sales >= 0 ? '+' : ''}{Math.round(g.sales * 100)}%</span>) : <span className="muted small">—</span>}</td></tr>; })}
      </tbody><tfoot><tr><td colSpan={2}>Total costs (variable + fixed){o.stockAdjustment ? ' including stock movement' : ''}</td><td className="r">{inr(pm(o.totalCosts))}</td><td className="r">{o.sales > 0 ? `${((o.totalCosts / o.sales) * 100).toFixed(1)}%` : '—'}</td><td colSpan={2}></td></tr></tfoot></table></div>
    </Panel>

    <CostReview c={c} a={a} reload={reload} editable />
    <Leakage a={a} />
    {!staff && <p className="sub">Your answers in the cost review are saved right away and change every figure that depends on them.</p>}
  </Page>;
}

/* ───────────── the owner-language cost review ───────────── */
type Ans = 'yes' | 'no' | 'partly';
function CostReview({ c, a, reload }: { c: any; a: any; reload: () => void; editable?: boolean }) {
  const [all, setAll] = useState(false), [busy, setBusy] = useState(''), [skipped, setSkipped] = useState<string[]>([]), [err, setErr] = useState('');
  const [share, setShare] = useState<Record<string, number>>({});
  const rows: any[] = a.classification;
  const sens: Record<string, number> = Object.fromEntries((a.owner.breakEven.sensitivity ?? []).map((s: any) => [s.ledger, Math.abs(s.delta ?? 0)]));
  const todo = rows.filter((r) => r.source === 'auto' && r.confidence < 0.8 && !skipped.includes(r.ledger)).sort((x, y) => (sens[y.ledger] ?? 0) - (sens[x.ledger] ?? 0) || Math.abs(y.total) - Math.abs(x.total));
  const list = all ? rows : todo;
  const save = async (ledger: string, body: any) => {
    setBusy(ledger); setErr('');
    try { await api(`/api/companies/${c.id}/classification`, { method: 'PUT', body: { items: [{ ledger, ...body }] } }); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };
  const answer = (r: any, ans: Ans) => save(r.ledger, { bucket: ans === 'no' ? 'fixed' : 'variable', varShare: ans === 'yes' ? 1 : ans === 'no' ? 0 : (share[r.ledger] ?? Math.round((r.varShare || 0.5) * 100)) / 100, tags: r.tags });
  const toggle = (r: any, t: string) => { const tags = r.tags.includes(t) ? r.tags.filter((x: string) => x !== t) : [...r.tags, t]; return save(r.ledger, { bucket: r.bucket, varShare: r.varShare, tags }); };
  const cur = (r: any): Ans => (r.bucket === 'fixed' ? 'no' : r.varShare >= 0.999 ? 'yes' : 'partly');
  return <Panel title="Check how your costs behave" sub={todo.length ? `${todo.length} cost${todo.length > 1 ? 's' : ''} where BizLens is guessing. Your answer changes sales-needed-to-cover-costs and every projection.` : 'Every cost is confirmed or clearly behaves one way.'}
    right={<button className="btn small" onClick={() => setAll(!all)}>{all ? 'Show only guesses' : 'Show all costs'}</button>}>
    {err && <Notice tone="bad">{err}</Notice>}
    {list.length === 0 && <p className="muted" style={{ margin: 0 }}>Nothing to confirm. Use “Show all costs” to review any cost.</p>}
    <div className="review">{list.slice(0, all ? 60 : 8).map((r) => <div key={r.ledger} className="rv">
      <div className="rv-h"><b>{r.ledger}</b><span className="muted">{inr(r.total / a.owner.months)} a month</span>{r.source === 'manual' && <Tag tone="good">Confirmed</Tag>}{r.source === 'manual' && <button className="link small" onClick={() => save(r.ledger, { reset: true })}>Undo</button>}</div>
      <p className="rv-q">Does this cost usually rise when your sales rise?</p>
      <div className="pill-grp" role="group" aria-label={`Behaviour of ${r.ledger}`}>
        <button className={r.source === 'manual' && cur(r) === 'yes' ? 'on' : ''} disabled={busy === r.ledger} onClick={() => answer(r, 'yes')}>Yes, it moves with sales</button>
        <button className={r.source === 'manual' && cur(r) === 'no' ? 'on' : ''} disabled={busy === r.ledger} onClick={() => answer(r, 'no')}>No, it stays broadly fixed</button>
        <button className={r.source === 'manual' && cur(r) === 'partly' ? 'on' : ''} disabled={busy === r.ledger} onClick={() => answer(r, 'partly')}>Partly, split it</button>
        <button onClick={() => setSkipped([...skipped, r.ledger])}>Not sure</button>
      </div>
      {(cur(r) === 'partly' || r.cls === 'semi') && <label className="small muted" style={{ display: 'block', marginTop: 8 }}>About <input type="number" min={0} max={100} style={{ width: 64 }} defaultValue={Math.round((r.varShare || 0.5) * 100)} onChange={(e) => setShare({ ...share, [r.ledger]: Math.max(0, Math.min(100, Number(e.target.value))) })} onBlur={() => r.source === 'manual' && answer(r, 'partly')} />% of it moves with sales</label>}
      <div className="rv-tags">{[['interest', 'It is a loan or finance charge'], ['noncash', 'It needs no cash payment'], ['oneoff', 'It is one-off or unusual'], ['tax', 'It is tax'], ['ignore', 'Leave it out of the analysis']].map(([t, l]) => <label key={t}><input type="checkbox" checked={r.tags.includes(t)} disabled={busy === r.ledger} onChange={() => toggle(r, t)} />{l}</label>)}</div>
      <p className="small muted" style={{ margin: '6px 0 0' }}>{r.source === 'auto' ? `BizLens’s guess: ${r.reason}` : 'You confirmed this.'}</p>
    </div>)}</div>
  </Panel>;
}

function Leakage({ a }: { a: any }) {
  const trace = useTrace();
  const items: any[] = a.leakage ?? [];
  if (!items.length) return null;
  return <Panel title="Worth a closer look" sub="These are things to review, not savings you are sure to recover.">
    <div className="attn">{items.slice(0, 8).map((f) => <div key={f.id}><span className={`bar2 ${f.severity}`} /><div><h3>{f.title}</h3><p>{f.detail}</p>{f.action && <p className="do">{f.action}</p>}{f.evidence?.ledger && <button className="link small" onClick={() => trace.ledger(String(f.evidence.ledger))}>See the vouchers</button>}</div><span className="muted small" style={{ whiteSpace: 'nowrap' }}>{f.impact > 0 ? `up to ≈ ${inr(f.impact)}` : ''}</span></div>)}</div>
  </Panel>;
}
