import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { dateLabel, inr, parseNum, typeInr } from '../fmt';
import { Card, Notice, Spinner, useLoad } from '../ui';

type Field = [key: string, label: string, hint?: string];
const SECTIONS: { title: string; note?: string; fields: Field[] }[] = [
  { title: 'Profit & loss for the period', fields: [['R', 'Sales'], ['PUR', 'Purchases', 'enter 0 if none'], ['INT', 'Interest paid', 'enter 0 if none'], ['OI', 'Other income'], ['NC', 'Non-cash expenses (e.g. depreciation)'], ['INV', 'Change in inventory'], ['TP', 'Profit you are aiming for']] },
  { title: 'Variable costs', note: 'Costs that rise and fall with sales. Fill the parts and we add them up.', fields: [['DM', 'Direct material'], ['DL', 'Direct labour'], ['PKG', 'Packaging & freight'], ['OVC', 'Other variable costs']] },
  { title: 'Fixed costs', note: 'Costs you pay whatever your sales are.', fields: [['RENT', 'Rent'], ['SAL', 'Salaries'], ['UTIL', 'Utilities'], ['MKTG', 'Marketing'], ['ADMIN', 'Admin & other']] },
  { title: 'Balance sheet — today', fields: [['BS_CASH', 'Cash & bank'], ['BS_INV', 'Inventory'], ['BS_AR', 'Receivables'], ['BS_OTHER_CA', 'Other current assets'], ['BS_LOANS_ADV', 'Loans & advances given'], ['REALISABLE_FA', 'Fixed assets (what you could realise)'], ['BS_AP', 'Payables'], ['BS_CLX', 'Other current liabilities'], ['BS_STB', 'Short-term debt'], ['BS_LTB', 'Long-term debt'], ['BS_OTHER_LIAB', 'Other liabilities'], ['BS_EQ', 'Owners’ equity']] },
  { title: 'Concentration', fields: [['TOP_CUST_PCT', 'Top customers as % of sales'], ['TOP_SUPP_PCT', 'Top suppliers as % of purchases']] }
];
const VC_PARTS = ['DM', 'DL', 'PKG', 'OVC'], FC_PARTS = ['RENT', 'SAL', 'UTIL', 'MKTG', 'ADMIN'];
const today = new Date().toISOString().slice(0, 10);

export function ManualEntry({ c, a, staff, reload }: TabProps) {
  const periods = useLoad<any[]>(() => api(`/api/companies/${c.id}/manual-periods`), [c.id]);
  const [v, setV] = useState<Record<string, string>>({ M: '12', label: '', periodEnd: today, FC_INCLUDES_INT: 'no' });
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null), [busy, setBusy] = useState(false);
  const set = (k: string, val: string) => setV({ ...v, [k]: val });
  const load = (p: any) => { const x: Record<string, string> = { M: String(p.months), label: p.label, periodEnd: p.periodEnd, FC_INCLUDES_INT: p.inputs.FC_INCLUDES_INT === true || p.inputs.FC_INCLUDES_INT === 'yes' ? 'yes' : 'no' }; for (const [k, val] of Object.entries(p.inputs)) if (typeof val === 'string' || typeof val === 'number') x[k] = typeInr(String(val)); setV(x); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const sum = (keys: string[]) => keys.reduce((t, k) => t + parseNum(v[k] ?? ''), 0);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const inputs: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) if (!['M', 'label', 'periodEnd', 'FC_INCLUDES_INT'].includes(k) && val !== '') inputs[k] = String(parseNum(val));
    inputs.VC = String(sum(VC_PARTS)); inputs.FC = String(sum(FC_PARTS)); inputs.FC_INCLUDES_INT = v.FC_INCLUDES_INT;
    for (const k of ['PUR', 'INT', 'BS_CASH', 'BS_INV', 'BS_AR', 'BS_AP']) if (inputs[k] === undefined) inputs[k] = '0';
    try {
      await api(`/api/companies/${c.id}/manual-periods`, { method: 'PUT', body: { periodEnd: v.periodEnd, label: v.label || v.periodEnd, months: parseNum(v.M) || 12, inputs } });
      setMsg({ tone: 'good', text: 'Saved. Your overview, outlook and simulator now use these figures.' }); periods.reload(); reload();
    } catch (x: any) { setMsg({ tone: 'bad', text: x.message }); } finally { setBusy(false); }
  };
  const del = async (id: number) => { await api(`/api/companies/${c.id}/manual-periods/${id}`, { method: 'DELETE' }); periods.reload(); reload(); };
  return <div className="stack">
    {a?.errors?.length > 0 && <Notice tone="warn">{a.errors.join(' · ')}</Notice>}
    {staff && <form className="stack" onSubmit={save}>
      <Card title="Which period are these figures for?"><div className="grid g3">
        <label className="f">Name (e.g. “FY 2025-26”)<input value={v.label} onChange={(e) => set('label', e.target.value)} /></label>
        <label className="f">Period ends on<input type="date" value={v.periodEnd} onChange={(e) => set('periodEnd', e.target.value)} required /></label>
        <label className="f">Months covered<input value={v.M} onChange={(e) => set('M', e.target.value.replace(/\D/g, ''))} required /></label>
      </div></Card>
      {SECTIONS.map((s) => <Card key={s.title} title={s.title} right={s.title === 'Variable costs' ? <b className="num">{inr(sum(VC_PARTS))}</b> : s.title === 'Fixed costs' ? <b className="num">{inr(sum(FC_PARTS))}</b> : undefined}>
        {s.note && <p className="sub" style={{ marginTop: 0 }}>{s.note}</p>}
        <div className="grid g3">{s.fields.map(([k, label, hint]) => <label className="f" key={k}>{label}{hint && <span className="faint"> — {hint}</span>}<input inputMode="decimal" value={v[k] ?? ''} onChange={(e) => set(k, typeInr(e.target.value))} /></label>)}</div>
        {s.title === 'Fixed costs' && <label className="f" style={{ marginTop: 10, maxWidth: 360 }}>Do these fixed costs already include interest?<select value={v.FC_INCLUDES_INT} onChange={(e) => set('FC_INCLUDES_INT', e.target.value)}><option value="no">No — interest is separate</option><option value="yes">Yes — included above</option></select></label>}
      </Card>)}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save period'}</button></div>
    </form>}
    <Card title="Periods you have entered">{periods.loading ? <Spinner /> : !periods.data?.length ? <p className="sub">Nothing yet. Add your latest period above — add earlier periods too and BizLens will show your trend and a forecast.</p> :
      <table><thead><tr><th>Period</th><th>Ends</th><th>Months</th><th /></tr></thead><tbody>{periods.data.map((p) => <tr key={p.id}><td>{p.label}</td><td>{dateLabel(p.periodEnd)}</td><td>{p.months}</td><td className="right">{staff && <><button className="btn small" onClick={() => load(p)}>Edit</button> <button className="btn small" onClick={() => del(p.id)}>Delete</button></>}</td></tr>)}</tbody></table>}</Card>
  </div>;
}
