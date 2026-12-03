import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Chart, COLORS } from '../chart';
import { inr, parseNum, pct, typeInr } from '../fmt';
import { Fcst, Fig, How, Page, Panel, Strip } from '../kit';
import { Notice, Spinner } from '../ui';

type F = { k: string; label: string; def: number | string; money?: boolean; opts?: string[] };
const START: F = { k: 'startMonth', label: 'Starts in month', def: 1 };
export const DEFS: Record<string, { label: string; blurb: string; fields: F[] }> = {
  growth: { label: 'Grow (or lose) sales', blurb: 'What if sales change by a set amount?', fields: [{ k: 'salesPct', label: 'Sales change %', def: 10 }, START] },
  price: { label: 'Change prices', blurb: 'Raise or cut prices and guess how many sales you lose.', fields: [{ k: 'pricePct', label: 'Price change %', def: 5 }, { k: 'volumeLossPct', label: 'Sales lost %', def: 2 }, START] },
  supplierCost: { label: 'Suppliers charge more or less', blurb: 'A change in what you pay for what you sell.', fields: [{ k: 'pct', label: 'Change in supplier cost %', def: 5 }, START] },
  mix: { label: 'Sell a better mix', blurb: 'Shift sales towards higher-margin products.', fields: [{ k: 'marginPts', label: 'Margin points gained', def: 2 }, START] },
  costCut: { label: 'Cut costs', blurb: 'Trim fixed or variable costs.', fields: [{ k: 'pct', label: 'Cut %', def: 10 }, { k: 'on', label: 'On', def: 'fixed', opts: ['fixed', 'variable'] }, START] },
  hire: { label: 'Hire people', blurb: 'Add staff and, if you expect it, the sales they bring.', fields: [{ k: 'count', label: 'How many', def: 1 }, { k: 'costPerMonth', label: 'Cost per person a month (₹)', def: 40000, money: true }, { k: 'salesLiftPct', label: 'Extra sales %', def: 0 }, START] },
  loan: { label: 'Take a loan', blurb: 'See what it does to cash, interest and loan cover.', fields: [{ k: 'amount', label: 'Amount (₹)', def: 1000000, money: true }, { k: 'ratePct', label: 'Interest % a year', def: 11 }, { k: 'tenureMonths', label: 'Months to repay', def: 36 }, { k: 'purpose', label: 'Used for', def: 'cash', opts: ['cash', 'capex'] }, { k: 'revenueLiftPct', label: 'Extra sales %', def: 0 }, START] },
  repay: { label: 'Pay down debt', blurb: 'Use cash to repay borrowings.', fields: [{ k: 'amount', label: 'Amount (₹)', def: 500000, money: true }, START] },
  capex: { label: 'Buy equipment', blurb: 'Spend now, depreciate over its life.', fields: [{ k: 'amount', label: 'Cost (₹)', def: 2000000, money: true }, { k: 'lifeMonths', label: 'Useful life (months)', def: 60 }, { k: 'revenueLiftPct', label: 'Extra sales %', def: 0 }, START] },
  stockCut: { label: 'Hold less stock', blurb: 'Release cash by running stock down.', fields: [{ k: 'amount', label: 'Cash released (₹)', def: 500000, money: true }, { k: 'months', label: 'Over how many months', def: 3 }, START] },
  earlyDiscount: { label: 'Early-payment discount', blurb: 'Offer customers a discount to pay sooner.', fields: [{ k: 'discountPct', label: 'Discount %', def: 2 }, { k: 'uptakePct', label: 'Customers who take it %', def: 40 }, { k: 'daysAccelerated', label: 'Days sooner they pay', def: 20 }, START] },
  loseCustomer: { label: 'Lose a big customer', blurb: 'How exposed are you if they leave?', fields: [{ k: 'sharePct', label: 'Share of sales lost %', def: 25 }, START] }
};
export interface Dec { id: number; type: string; v: Record<string, string> }
let nextId = 1;
export const freshDec = (type: string): Dec => ({ id: nextId++, type, v: Object.fromEntries(DEFS[type].fields.map((f) => [f.k, f.money ? typeInr(String(f.def)) : String(f.def)])) });
export const decPayload = (d: Dec) => ({ type: d.type, ...Object.fromEntries(DEFS[d.type].fields.map((f) => [f.k, f.opts ? d.v[f.k] : parseNum(d.v[f.k])])) });

export function DecisionForm({ decs, setDecs }: { decs: Dec[]; setDecs: (d: Dec[]) => void }) {
  const upd = (id: number, k: string, v: string, money?: boolean) => setDecs(decs.map((d) => (d.id === id ? { ...d, v: { ...d.v, [k]: money ? typeInr(v) : v } } : d)));
  return <div className="stack">
    {decs.map((d) => <div key={d.id} className="dec">
      <div className="row"><b className="grow">{DEFS[d.type].label}</b><button className="btn small" onClick={() => setDecs(decs.filter((x) => x.id !== d.id))}>Remove</button></div>
      <p className="sub" style={{ margin: '2px 0 8px' }}>{DEFS[d.type].blurb}</p>
      <div className="grid g4">{DEFS[d.type].fields.map((f) => <label className="f" key={f.k}>{f.label}{f.opts ? <select value={d.v[f.k]} onChange={(e) => upd(d.id, f.k, e.target.value)}>{f.opts.map((o) => <option key={o}>{o}</option>)}</select> : <input inputMode="decimal" value={d.v[f.k]} onChange={(e) => upd(d.id, f.k, e.target.value, f.money)} />}</label>)}</div>
    </div>)}
    <div className="chips">{Object.entries(DEFS).map(([k, d]) => <button key={k} className="chip-btn" onClick={() => setDecs([...decs, freshDec(k)])}>+ {d.label}</button>)}</div>
  </div>;
}

export function Decisions({ a, c }: TabProps) {
  const [decs, setDecs] = useState<Dec[]>([freshDec('price')]);
  const [res, setRes] = useState<any>(null), [stress, setStress] = useState<any>(null);
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [shock, setShock] = useState('1');
  if (a.mode === 'manual' && !a.report) return <Page title="Decisions"><Notice>Enter a period first. Decisions start from your latest figures.</Notice></Page>;
  const body = { decisions: decs.map(decPayload) };
  const run = async (what: 'sim' | 'stress') => {
    setBusy(what); setErr('');
    try { if (what === 'sim') setRes(await api(`/api/companies/${c.id}/simulate`, { body })); else setStress(await api(`/api/companies/${c.id}/stress`, { body: { ...body, shock: Number(shock) } })); }
    catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };
  const s = res?.summary;
  const mths = (r: any) => r.scenario.months.map((m: number) => `M${m}`);
  return <Page title="Decisions" sub="Try a change before you make it. Every test starts from the same run-rate you see on Home, and the stress test uses exactly the same decisions.">
    <Panel title="What would you like to test?" sub="Combine several to see the total effect.">
      <DecisionForm decs={decs} setDecs={setDecs} />
      <div className="row wrap" style={{ marginTop: 14 }}>
        <button className="btn primary" disabled={!!busy || !decs.length} onClick={() => run('sim')}>Show the next 12 months</button>
        <span className="grow" />
        <label className="row gap8 small muted">How rough a year <select value={shock} onChange={(e) => setShock(e.target.value)}><option value="0.5">Calmer than usual</option><option value="1">Like your past</option><option value="2">Much rougher</option></select></label>
        <button className="btn" disabled={!!busy} onClick={() => run('stress')}>Stress test</button>
      </div>
      {err && <div style={{ marginTop: 10 }}><Notice tone="bad">{err}</Notice></div>}
    </Panel>
    {busy && <Spinner />}
    {res && <>
      <Notice tone={s.profit12.delta >= 0 && s.minCash.scenario >= 0 ? 'good' : 'warn'}><Fcst /> {res.verdict}</Notice>
      <Strip cols={4}>
        <Fig label="Profit, next 12 months" value={inr(s.profit12.scenario)} tone={s.profit12.delta < 0 ? 'bad' : 'good'} sub={`${inr(s.profit12.delta, { sign: true })} vs no change`} />
        <Fig label="Cash after 12 months" value={inr(s.cashEnd.scenario)} tone={s.cashEnd.delta < 0 ? 'bad' : ''} sub={`${inr(s.cashEnd.delta, { sign: true })} vs no change`} />
        <Fig label="Lowest cash on the way" value={inr(s.minCash.scenario)} tone={s.minCash.scenario < 0 ? 'bad' : ''} sub={`in month ${s.minCash.month}`} />
        <Fig label="Loan payment cover" value={s.dscr.scenario != null ? `${s.dscr.scenario.toFixed(1)}×` : '—'} sub={s.dscr.baseline != null ? `now ${s.dscr.baseline.toFixed(1)}×` : undefined} />
      </Strip>
      <div className="split2">
        <Panel title="Cash month by month"><Chart height={250} option={{ legend: { top: 0, right: 0, itemWidth: 14, itemHeight: 8 }, tooltip: { trigger: 'axis', valueFormatter: (v: any) => inr(v) }, xAxis: { type: 'category', data: mths(res) }, series: [{ name: 'No change', type: 'line', data: res.baseline.cash, symbol: 'none', lineStyle: { type: 'dashed', color: COLORS.grey } }, { name: 'With these decisions', type: 'line', data: res.scenario.cash, symbol: 'none', lineStyle: { width: 2.5, color: COLORS.brand }, markLine: { silent: true, symbol: 'none', lineStyle: { color: COLORS.red }, label: { formatter: 'No cash' }, data: [{ yAxis: 0 }] } }] }} label="Cash with and without the decisions" /></Panel>
        <Panel title="Profit month by month"><Chart height={250} option={{ legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 8 }, tooltip: { trigger: 'axis', valueFormatter: (v: any) => inr(v) }, xAxis: { type: 'category', data: mths(res) }, series: [{ name: 'No change', type: 'bar', data: res.baseline.profit, barMaxWidth: 14, itemStyle: { color: COLORS.grey } }, { name: 'With these decisions', type: 'bar', data: res.scenario.profit, barMaxWidth: 14, itemStyle: { color: COLORS.brand } }] }} label="Profit with and without the decisions" /></Panel>
      </div>
      <How><ul>{res.notes.map((n: string) => <li key={n}>{n}</li>)}</ul></How>
    </>}
    {stress && <Panel title="What could happen over a year" sub={`${stress.runs.toLocaleString('en-IN')} possible years, built from how much your own sales and costs have moved from month to month.`} right={<Fcst />}>
      <Strip cols={4}>
        <Fig label="Typical year's profit" value={inr(stress.profit.p50)} sub={`Likely range ${inr(stress.profit.p25)} to ${inr(stress.profit.p75)}`} />
        <Fig label="A bad year (1 in 20)" value={inr(stress.profit.p5)} tone={stress.profit.p5 < 0 ? 'bad' : ''} />
        <Fig label="Chance of a loss" value={pct(stress.probLoss, 0)} tone={stress.probLoss > 0.2 ? 'bad' : ''} />
        <Fig label="Chance cash runs out" value={pct(stress.probCashNegative, 0)} tone={stress.probCashNegative > 0.1 ? 'bad' : ''} sub={`Worst low point ${inr(stress.worstMinCash)}`} />
      </Strip>
      <Chart height={220} option={{ tooltip: { trigger: 'axis', formatter: (p: any) => { const h = stress.histogram[p[0].dataIndex]; return `${inr(h.lo)} to ${inr(h.hi)}<br/>${h.count} of ${stress.runs} years`; } }, xAxis: { type: 'category', data: stress.histogram.map((h: any) => inr((h.lo + h.hi) / 2)), axisLabel: { color: '#5d6b82', fontSize: 11, hideOverlap: true } }, series: [{ type: 'bar', barCategoryGap: '8%', data: stress.histogram.map((h: any) => ({ value: h.count, itemStyle: { color: h.hi <= 0 ? COLORS.red : COLORS.teal2 } })) }] }} label="How profit is spread across possible years" />
    </Panel>}
  </Page>;
}
