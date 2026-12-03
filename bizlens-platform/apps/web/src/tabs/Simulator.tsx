import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Badge, Card, Notice, Spinner, Stat } from '../ui';
import { Chart, COLORS } from '../chart';
import { inr, num, parseNum, pct, typeInr } from '../fmt';

type F = { k: string; label: string; def: number | string; money?: boolean; opts?: string[] };
const START: F = { k: 'startMonth', label: 'Starts in month', def: 1 };
const DEFS: Record<string, { label: string; blurb: string; fields: F[] }> = {
  hire: { label: 'Hire people', blurb: 'Add staff and (optionally) the sales they bring.', fields: [{ k: 'count', label: 'How many', def: 1 }, { k: 'costPerMonth', label: 'Cost per person / month (₹)', def: 40000, money: true }, { k: 'salesLiftPct', label: 'Sales lift %', def: 0 }, START] },
  loan: { label: 'Take a loan', blurb: 'See what it does to cash, interest and your debt cover.', fields: [{ k: 'amount', label: 'Amount (₹)', def: 1000000, money: true }, { k: 'ratePct', label: 'Interest % p.a.', def: 11 }, { k: 'tenureMonths', label: 'Tenure (months)', def: 36 }, { k: 'purpose', label: 'Used for', def: 'cash', opts: ['cash', 'capex'] }, { k: 'revenueLiftPct', label: 'Sales lift %', def: 0 }, START] },
  earlyDiscount: { label: 'Early-payment discount', blurb: 'Offer customers a discount to pay sooner.', fields: [{ k: 'discountPct', label: 'Discount %', def: 2 }, { k: 'uptakePct', label: 'Customers who take it %', def: 40 }, { k: 'daysAccelerated', label: 'Days sooner they pay', def: 20 }, START] },
  price: { label: 'Change prices', blurb: 'Raise or cut prices and guess the volume reaction.', fields: [{ k: 'pricePct', label: 'Price change %', def: 5 }, { k: 'volumeLossPct', label: 'Volume lost %', def: 2 }, START] },
  loseCustomer: { label: 'Lose a big customer', blurb: 'How exposed are you if they leave?', fields: [{ k: 'sharePct', label: 'Share of sales lost %', def: 25 }, START] },
  capex: { label: 'Buy equipment', blurb: 'Spend now, depreciate over its life.', fields: [{ k: 'amount', label: 'Cost (₹)', def: 2000000, money: true }, { k: 'lifeMonths', label: 'Useful life (months)', def: 60 }, { k: 'revenueLiftPct', label: 'Sales lift %', def: 0 }, START] },
  costCut: { label: 'Cut costs', blurb: 'Trim fixed or variable costs.', fields: [{ k: 'pct', label: 'Cut %', def: 10 }, { k: 'on', label: 'On', def: 'fixed', opts: ['fixed', 'variable'] }, START] },
  growth: { label: 'Grow sales', blurb: 'What if sales grow (or fall)?', fields: [{ k: 'salesPct', label: 'Sales change %', def: 15 }, START] }
};
interface Dec { id: number; type: string; v: Record<string, string> }
let nextId = 1;
const fresh = (type: string): Dec => ({ id: nextId++, type, v: Object.fromEntries(DEFS[type].fields.map((f) => [f.k, f.money ? typeInr(String(f.def)) : String(f.def)])) });
const payload = (d: Dec) => ({ type: d.type, ...Object.fromEntries(DEFS[d.type].fields.map((f) => [f.k, f.opts ? d.v[f.k] : parseNum(d.v[f.k])])) });

export function Simulator({ a, c }: TabProps) {
  const [decs, setDecs] = useState<Dec[]>([fresh('hire')]);
  const [res, setRes] = useState<any>(null), [stress, setStress] = useState<any>(null), [goal, setGoal] = useState<any>(null);
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [target, setTarget] = useState(''), [shock, setShock] = useState('1');
  if (a.mode === 'manual' && !a.report) return <Notice>Enter a period first — the simulator starts from your latest figures.</Notice>;
  const body = { decisions: decs.map(payload) };
  const run = async (what: 'sim' | 'stress' | 'goal') => {
    setBusy(what); setErr('');
    try {
      if (what === 'sim') setRes(await api(`/api/companies/${c.id}/simulate`, { body }));
      if (what === 'stress') setStress(await api(`/api/companies/${c.id}/stress`, { body: { ...body, shock: Number(shock) } }));
      if (what === 'goal') setGoal(await api(`/api/companies/${c.id}/goal`, { body: { target: parseNum(target) } }));
    } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };
  const upd = (id: number, k: string, v: string, money?: boolean) => setDecs(decs.map((d) => (d.id === id ? { ...d, v: { ...d.v, [k]: money ? typeInr(v) : v } } : d)));
  const s = res?.summary;
  return <div className="stack">
    <Card title="Decisions to test" right={<select value="" onChange={(e) => e.target.value && setDecs([...decs, fresh(e.target.value)])}><option value="">+ Add a decision…</option>{Object.entries(DEFS).map(([k, d]) => <option key={k} value={k}>{d.label}</option>)}</select>}>
      {!decs.length && <p className="sub">Add one or more decisions. Combine them to see the total effect on profit, cash and debt cover.</p>}
      <div className="stack">{decs.map((d) => <div key={d.id} style={{ borderLeft: '3px solid var(--accent)', paddingLeft: 12 }}>
        <div className="row"><b className="grow">{DEFS[d.type].label}</b><span className="sub">{DEFS[d.type].blurb}</span><button className="btn small" onClick={() => setDecs(decs.filter((x) => x.id !== d.id))}>Remove</button></div>
        <div className="grid g4" style={{ marginTop: 8 }}>{DEFS[d.type].fields.map((f) => <label className="f" key={f.k}>{f.label}{f.opts ? <select value={d.v[f.k]} onChange={(e) => upd(d.id, f.k, e.target.value)}>{f.opts.map((o) => <option key={o}>{o}</option>)}</select> : <input value={d.v[f.k]} onChange={(e) => upd(d.id, f.k, e.target.value, f.money)} />}</label>)}</div>
      </div>)}</div>
      <div className="row wrap" style={{ marginTop: 14 }}><button className="btn primary" disabled={!!busy} onClick={() => run('sim')}>Run 12-month projection</button>
        <span className="grow" /><label className="row gap8 small muted">Market shock <select value={shock} onChange={(e) => setShock(e.target.value)}><option value="0.5">Mild</option><option value="1">Normal</option><option value="2">Harsh</option></select></label><button className="btn" disabled={!!busy} onClick={() => run('stress')}>Stress test (2,000 futures)</button></div>
      {err && <div style={{ marginTop: 10 }}><Notice tone="bad">{err}</Notice></div>}
    </Card>
    {busy === 'sim' && <Spinner />}
    {res && <>
      <Notice tone={res.summary.profit12.delta >= 0 && res.summary.minCash.scenario >= 0 ? 'good' : 'warn'}>{res.verdict}</Notice>
      <div className="grid g4">
        <Stat label="12-month profit" value={inr(s.profit12.scenario)} sub={`${inr(s.profit12.delta, { sign: true })} vs now (${inr(s.profit12.baseline)})`} tone={s.profit12.delta < 0 ? 'bad' : 'good'} />
        <Stat label="Cash after 12 months" value={inr(s.cashEnd.scenario)} sub={`${inr(s.cashEnd.delta, { sign: true })} vs now`} tone={s.cashEnd.delta < 0 ? 'bad' : 'good'} />
        <Stat label="Lowest cash on the way" value={inr(s.minCash.scenario)} sub={`month ${s.minCash.month}`} tone={s.minCash.scenario < 0 ? 'bad' : ''} />
        <Stat label="Debt service cover" value={s.dscr.scenario != null ? num(s.dscr.scenario, 2) : '—'} sub={s.dscr.baseline != null ? `now ${num(s.dscr.baseline, 2)}` : undefined} />
      </div>
      <div className="grid g2">
        <Card title="Cash, month by month"><Chart height={260} option={{ legend: { top: 0, right: 0 }, xAxis: { type: 'category', data: res.scenario.months.map((m: number) => `M${m}`) }, series: [{ name: 'Without these decisions', type: 'line', data: res.baseline.cash, itemStyle: { color: COLORS.grey }, lineStyle: { type: 'dashed' } }, { name: 'With them', type: 'line', data: res.scenario.cash, itemStyle: { color: COLORS.teal } }] }} /></Card>
        <Card title="Profit, month by month"><Chart height={260} option={{ legend: { top: 0, right: 0 }, xAxis: { type: 'category', data: res.scenario.months.map((m: number) => `M${m}`) }, series: [{ name: 'Without', type: 'bar', data: res.baseline.profit, itemStyle: { color: COLORS.grey } }, { name: 'With', type: 'bar', data: res.scenario.profit, itemStyle: { color: COLORS.teal } }] }} /></Card>
      </div>
      {res.notes?.length > 0 && <Card title="Things to keep in mind"><ul>{res.notes.map((n: string) => <li key={n}>{n}</li>)}</ul></Card>}
    </>}
    {busy === 'stress' && <Spinner />}
    {stress && <Card title="Stress test — what could happen over the next 12 months" right={<span className="sub">{stress.runs.toLocaleString('en-IN')} simulated futures from your own volatility</span>}>
      <div className="grid g4"><Stat label="Typical profit" value={inr(stress.profit.p50)} sub={`Likely range ${inr(stress.profit.p25)} to ${inr(stress.profit.p75)}`} /><Stat label="Bad year (1 in 20)" value={inr(stress.profit.p5)} tone={stress.profit.p5 < 0 ? 'bad' : ''} /><Stat label="Chance of a loss" value={pct(stress.probLoss, 0)} tone={stress.probLoss > 0.2 ? 'bad' : ''} /><Stat label="Chance cash runs out" value={pct(stress.probCashNegative, 0)} tone={stress.probCashNegative > 0.1 ? 'bad' : ''} sub={`Worst low point ${inr(stress.worstMinCash)}`} /></div>
      <Chart height={220} option={{ xAxis: { type: 'category', data: stress.histogram.map((h: any) => inr((h.lo + h.hi) / 2)), axisLabel: { color: '#667082', fontSize: 11 } }, tooltip: { trigger: 'axis' }, series: [{ type: 'bar', data: stress.histogram.map((h: any) => ({ value: h.count, itemStyle: { color: h.hi <= 0 ? COLORS.red : COLORS.teal2 } })) }] }} />
    </Card>}
    <Card title="Goal planner" right={<Badge>What would it take?</Badge>}>
      <div className="row wrap"><label className="f">I want annual profit of (₹)<input value={target} onChange={(e) => setTarget(typeInr(e.target.value))} placeholder="e.g. 50,00,000" /></label><button className="btn primary" style={{ alignSelf: 'flex-end' }} disabled={!target || !!busy} onClick={() => run('goal')}>Show me how</button></div>
      {goal && <div className="stack" style={{ marginTop: 12 }}>
        <Notice tone={goal.plan.feasible ? 'good' : 'warn'}>{goal.message}</Notice>
        <table><thead><tr><th>Lever</th><th className="r">Needed alone</th><th className="r">Realistic max</th><th>Realism</th></tr></thead><tbody>{goal.levers.map((l: any) => <tr key={l.key}><td>{l.label}</td><td className="r">{l.neededPct != null ? `${num(l.neededPct * 100, 1)}%` : '—'}</td><td className="r">{`${num(l.achievablePct * 100, 1)}%`}</td><td><Badge tone={l.rating === 'realistic' ? 'good' : l.rating === 'stretch' ? 'warn' : 'bad'}>{l.rating}</Badge></td></tr>)}</tbody></table>
        {goal.plan.allocation.length > 0 && <><b>A combined plan</b><table><tbody>{goal.plan.allocation.map((p: any) => <tr key={p.label}><td>{p.label}</td><td className="r">{num(p.pct * 100, 1)}%</td><td className="r">{inr(p.profit)}</td></tr>)}</tbody></table></>}
      </div>}
    </Card>
  </div>;
}
