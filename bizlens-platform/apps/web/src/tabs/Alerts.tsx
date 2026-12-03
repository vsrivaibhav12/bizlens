import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { ago, grp, inr, pct } from '../fmt';
import { Badge, Card, Empty, Notice, Spinner, useLoad } from '../ui';
import { Chart, COLORS } from '../chart';

const METRICS: [string, string, 'inr' | 'pct' | 'n'][] = [['sales', 'Sales / month', 'inr'], ['netProfit', 'Profit', 'inr'], ['cmPct', 'Contribution margin', 'pct'], ['opPct', 'Operating margin', 'pct'], ['dso', 'Days to collect', 'n'], ['dio', 'Days of stock', 'n'], ['dpo', 'Days to pay', 'n'], ['cashRunway', 'Cash runway (months)', 'n'], ['cash', 'Cash & bank', 'inr'], ['score', 'BizLens score', 'n']];
const fmtM = (k: string, v: number | null | undefined) => { const t = METRICS.find((m) => m[0] === k)?.[2]; return v == null ? '—' : t === 'inr' ? inr(v) : t === 'pct' ? pct(v) : grp(v, 1); };
const VERDICT: Record<string, { tone: string; text: string }> = { improved: { tone: 'good', text: 'Improved ✓' }, worsened: { tone: 'bad', text: 'Got worse' }, unchanged: { tone: '', text: 'No change yet' }, unknown: { tone: '', text: '' } };

export function Alerts({ c, staff }: TabProps) {
  const alerts = useLoad<any[]>(() => api(`/api/companies/${c.id}/alerts`), [c.id]);
  const actions = useLoad<any[]>(() => api(`/api/companies/${c.id}/actions`), [c.id]);
  const hist = useLoad<any[]>(() => api(`/api/companies/${c.id}/history`), [c.id]);
  const [metric, setMetric] = useState('sales');
  const [nf, setNf] = useState({ title: '', metricKey: '' });
  const ack = async (id: number) => { await api(`/api/companies/${c.id}/alerts/${id}/ack`, { body: {} }); alerts.reload(); };
  const setStatus = async (id: number, status: string) => { await api(`/api/companies/${c.id}/actions/${id}`, { method: 'PATCH', body: { status } }); actions.reload(); };
  const add = async (e: React.FormEvent) => { e.preventDefault(); await api(`/api/companies/${c.id}/actions`, { body: { title: nf.title, metricKey: nf.metricKey || undefined } }); setNf({ title: '', metricKey: '' }); actions.reload(); };
  const open = (alerts.data ?? []).filter((a) => !a.acknowledged);
  return <div className="stack">
    <Card title="Alerts" right={<span className="sub">BizLens checks every time new data arrives</span>}>
      {alerts.loading ? <Spinner /> : !open.length ? <Empty>No open alerts. You’ll see something here the moment a number moves the wrong way.</Empty> :
        open.map((a) => <div key={a.id} className={`finding ${a.severity}`}><div className="sev" /><div><div className="t">{a.title} <Badge tone={a.severity}>{a.period}</Badge></div><div className="d">{a.detail}</div></div><div className="right">{staff && <button className="btn small" onClick={() => ack(a.id)}>Got it</button>}</div></div>)}
    </Card>
    <Card title="Actions we are tracking" right={<span className="sub">Each one is measured before and after</span>}>
      {actions.loading ? <Spinner /> : !actions.data?.length ? <Empty>Nothing tracked yet. Use “Track” on any finding to turn it into an action with a measured result.</Empty> :
        <table><thead><tr><th>Action</th><th>Status</th><th>Measure</th><th>Result</th><th /></tr></thead><tbody>{actions.data.map((a) => <tr key={a.id}><td><b>{a.title}</b>{a.advice && <div className="small muted">{a.advice}</div>}</td>
          <td><Badge tone={a.status === 'done' ? 'good' : a.status === 'dropped' ? '' : 'info'}>{a.status}</Badge></td>
          <td className="small">{a.metric_key ? <>{METRICS.find((m) => m[0] === a.metric_key)?.[1] ?? a.metric_key}: {fmtM(a.metric_key, a.metric_before)} → {fmtM(a.metric_key, a.status === 'done' ? a.metric_after : a.metric_now)}</> : <span className="muted">—</span>}</td>
          <td>{VERDICT[a.verdict]?.text && <Badge tone={VERDICT[a.verdict].tone}>{VERDICT[a.verdict].text}</Badge>}</td>
          <td className="right">{staff && (a.status === 'open' ? <><button className="btn small" onClick={() => setStatus(a.id, 'done')}>Done</button> <button className="btn small" onClick={() => setStatus(a.id, 'dropped')}>Drop</button></> : <button className="btn small" onClick={() => setStatus(a.id, 'open')}>Reopen</button>)}</td></tr>)}</tbody></table>}
      {staff && <form className="row wrap" style={{ marginTop: 14 }} onSubmit={add}><input style={{ flex: 1, minWidth: 220 }} placeholder="Add your own action, e.g. “Call Delta Retail about overdue invoices”" value={nf.title} onChange={(e) => setNf({ ...nf, title: e.target.value })} required />
        <select value={nf.metricKey} onChange={(e) => setNf({ ...nf, metricKey: e.target.value })}><option value="">Measure: none</option>{METRICS.filter((m) => m[0] !== 'sales' && m[0] !== 'netProfit' && m[0] !== 'cash' && m[0] !== 'score').map((m) => <option key={m[0]} value={m[0]}>{m[1]}</option>)}</select><button className="btn primary">Add</button></form>}
    </Card>
    <Card title="History" right={<select value={metric} onChange={(e) => setMetric(e.target.value)}>{METRICS.map((m) => <option key={m[0]} value={m[0]}>{m[1]}</option>)}</select>}>
      {hist.loading ? <Spinner /> : (hist.data?.length ?? 0) < 2 ? <Notice>History builds up month by month as data arrives.</Notice> :
        <Chart height={260} option={{ xAxis: { type: 'category', data: hist.data!.map((h) => h.period) }, tooltip: { trigger: 'axis', valueFormatter: (v: number) => fmtM(metric, v) }, yAxis: { type: 'value', axisLabel: { color: '#94a3b8', formatter: (v: number) => fmtM(metric, v) }, scale: true }, series: [{ type: 'line', data: hist.data!.map((h) => h[metric] ?? null), itemStyle: { color: COLORS.teal }, areaStyle: { color: 'rgba(14,107,99,.10)' } }] }} />}
      <p className="sub">Last updated {ago(c.last_sync_at)}.</p>
    </Card>
  </div>;
}
