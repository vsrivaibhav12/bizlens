import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { dateLabel, inr, parseNum, typeInr } from '../fmt';
import { Empty2, Page, Panel, Progress, Tag } from '../kit';
import { Notice, Spinner, useLoad } from '../ui';
import { DecisionForm, decPayload, freshDec, type Dec } from './Decisions';

const STATE: Record<string, [string, string]> = { reached: ['good', 'Reached'], 'on-track': ['good', 'On track'], behind: ['warn', 'Behind'], 'in-progress': ['', 'In progress'], 'no-data': ['', 'No data yet'] };

export function Goals({ c }: TabProps) {
  const g = useLoad<any>(() => api(`/api/companies/${c.id}/goals`), [c.id, c.data_version]);
  const [adding, setAdding] = useState(false);
  if (g.loading) return <Spinner />;
  if (g.error) return <Notice tone="bad">{g.error}</Notice>;
  const goals: any[] = g.data.goals, types: any[] = g.data.types;
  const fmt = (type: string, v: number | null) => { const t = types.find((x) => x.type === type); return v == null ? '—' : t?.unit === 'percent' ? `${v.toFixed(1)}%` : inr(v); };
  const patch = async (id: number, body: any) => { await api(`/api/companies/${c.id}/goals/${id}`, { method: 'PATCH', body }); g.reload(); };
  return <Page title="My Goals" sub="A few targets you set yourself. BizLens shows how far you are and what is in the way, using plain arithmetic." actions={!adding ? <button className="btn primary" onClick={() => setAdding(true)}>Add a goal</button> : undefined}>
    {adding && <AddGoal c={c} types={types} done={() => { setAdding(false); g.reload(); }} />}
    {!goals.length && !adding && <Empty2 title="No goals yet" action={<button className="btn primary" onClick={() => setAdding(true)}>Add your first goal</button>}>Pick something like “more monthly profit” or “less stock”, set a target, and BizLens tracks it as new data arrives.</Empty2>}
    <div className="stack24">{goals.map((x) => { const [tone, label] = x.state === 'done' ? ['good', 'Done'] : STATE[x.status] ?? ['', x.status]; const t = types.find((y) => y.type === x.type);
      return <Panel key={x.id} title={t?.label ?? x.type} right={<Tag tone={tone}>{label}</Tag>} sub={t?.hint}>
        <div className="goal-line"><span><small>Started at</small><b>{fmt(x.type, x.start)}</b></span><Progress value={x.progress} tone={tone} /><span><small>Target{x.dueBy ? ` by ${dateLabel(x.dueBy)}` : ''}</small><b>{fmt(x.type, x.target)}</b></span></div>
        <p style={{ margin: '10px 0 0' }}><b>Now {fmt(x.type, x.current)}.</b> <span className="muted">{x.gapReason}</span></p>
        {x.expected && <p className="sub">{x.expected.text}</p>}
        {x.note && <p className="sub">“{x.note}”</p>}
        <div className="row" style={{ marginTop: 10 }}>{x.state === 'active' ? <><button className="btn small" onClick={() => patch(x.id, { status: 'done' })}>Mark done</button><button className="btn small" onClick={() => patch(x.id, { status: 'dropped' })}>Drop this goal</button></> : <button className="btn small" onClick={() => patch(x.id, { status: 'active' })}>Make active again</button>}</div>
      </Panel>; })}</div>
  </Page>;
}

function AddGoal({ c, types, done }: { c: any; types: any[]; done: () => void }) {
  const [type, setType] = useState(types[0].type), [target, setTarget] = useState(''), [due, setDue] = useState(''), [note, setNote] = useState('');
  const [plan, setPlan] = useState<Dec[]>([]), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const t = types.find((x) => x.type === type);
  const save = async () => {
    setBusy(true); setErr('');
    try { await api(`/api/companies/${c.id}/goals`, { body: { type, target: parseNum(target), dueBy: due || null, note: note || null, plan: plan.length ? plan.map(decPayload) : null } }); done(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return <Panel title="New goal" right={<button className="btn small" onClick={done}>Cancel</button>}>
    <div className="grid g3">
      <label className="f">What do you want to change?<select value={type} onChange={(e) => setType(e.target.value)}>{types.map((x) => <option key={x.type} value={x.type}>{x.label}</option>)}</select></label>
      <label className="f">Target {t.unit === 'percent' ? '(%)' : '(₹)'}<input inputMode="decimal" value={target} onChange={(e) => setTarget(t.unit === 'percent' ? e.target.value : typeInr(e.target.value))} /></label>
      <label className="f">By when (optional)<input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
    </div>
    <p className="sub">{t.hint}.</p>
    <label className="f">A note to yourself (optional)<input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
    {(type === 'profit' || type === 'cash') && <details style={{ marginTop: 12 }}><summary>Attach a plan from Decisions</summary><p className="sub">Add the changes you intend to make. BizLens shows what they should add each month, next to your progress.</p><DecisionForm decs={plan} setDecs={setPlan} /></details>}
    {err && <Notice tone="bad">{err}</Notice>}
    <div className="row" style={{ marginTop: 12 }}><button className="btn primary" disabled={busy || !target} onClick={save}>Save goal</button></div>
  </Panel>;
}
void freshDec;
