import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { ago, dateLabel, inr, inrFull } from '../fmt';
import { Empty2, Fig, How, Page, Panel, Strip, Tag } from '../kit';
import { Notice } from '../ui';

const GLOSSARY: [string, string][] = [
  ['Sales', 'Everything you sold in the period, net of returns.'],
  ['Variable costs', 'Costs that usually rise and fall with sales, including the change in stock.'],
  ['Contribution', 'Sales minus variable costs: what is left to pay fixed costs.'],
  ['Fixed costs', 'Costs that stay broadly the same whatever you sell, including interest and depreciation.'],
  ['Profit', 'Contribution minus fixed costs, plus other income, minus tax.'],
  ['Cash profit', 'Profit plus costs that need no cash payment. It is not the change in your bank balance.'],
  ['Sales needed to cover costs', 'Fixed costs divided by the share of each sale that is left after variable costs.'],
  ['Estimated', 'Worked out from other figures rather than read directly from Tally.'],
  ['Forecast', 'A look ahead. Never a recorded figure.']
];

export function DataTrust({ a, c, staff: _staff, reload }: TabProps) {
  const [token, setToken] = useState(''), [err, setErr] = useState(''), [asked, setAsked] = useState(false);
  const tally = c.source === 'tally';
  const rec = a && !a.empty ? a.reconcile : null;
  const o = a && !a.empty ? a.owner : null;
  const gen = async () => { setErr(''); try { setToken((await api(`/api/companies/${c.id}/agent-token`, { body: { label: 'Office PC' } })).token); } catch (e: any) { setErr(e.message); } };
  const syncNow = async () => { await api(`/api/companies/${c.id}/sync-request`, { body: {} }); setAsked(true); reload(); };
  const alive = c.agentLastSeen && Date.now() - Date.parse(c.agentLastSeen) < 5 * 60 * 1000;
  const last = c.syncs?.[0], lastOk = c.syncs?.find((s: any) => s.status === 'ok');
  const server = window.location.origin;
  return <Page title="Data & Trust" sub="What BizLens read, how it was checked, and how every figure ties back to your books.">
    {tally && <Strip cols={4}>
      <Fig label="Last verified read" value={lastOk ? ago(lastOk.finished_at ?? lastOk.started_at) : 'None yet'} tone={last?.status === 'rejected' ? 'warn' : ''} sub={last?.status === 'rejected' ? 'The newest read was not published' : lastOk ? `${(lastOk.vouchers ?? 0).toLocaleString('en-IN')} vouchers` : undefined} />
      <Fig label="Agent" value={alive ? 'Online' : c.agentLastSeen ? 'Offline' : 'Not connected'} tone={alive ? 'good' : 'warn'} sub={c.agentLastSeen ? `last seen ${ago(c.agentLastSeen)}` : undefined} />
      <Fig label="Reconciliation" value={rec ? (rec.status === 'verified' ? 'Verified' : rec.status === 'differences' ? 'Differences' : 'Not possible') : '—'} tone={rec?.status === 'verified' ? 'good' : rec?.status === 'differences' ? 'bad' : ''} sub={rec ? `${rec.matched} of ${rec.checked} ledgers match Tally` : undefined} />
      <Fig label="Data window" value={a && !a.empty ? `${Math.round(a.months)} months` : '—'} sub={a && !a.empty ? `${dateLabel(a.from)} to ${dateLabel(a.to)}` : undefined} />
    </Strip>}
    {last?.status === 'rejected' && <Notice tone="warn"><b>The latest read from Tally was not published.</b> Your numbers are still from the last complete read ({lastOk ? ago(lastOk.started_at) : 'none'}).<ul style={{ margin: '6px 0 0' }}>{(last.reasons ?? []).map((r: any) => <li key={r.code}>{r.message}</li>)}</ul></Notice>}
    {rec && <Panel title="Do the numbers match Tally?" sub="BizLens rebuilds every ledger's closing balance from its vouchers and compares it with the figure Tally itself reports.">
      {rec.mismatches.length === 0 ? <p style={{ margin: 0 }}>Every ledger checked matches. Each number on screen can be traced to its vouchers.</p>
        : <div className="scroll"><table className="dt plainrows"><thead><tr><th>Ledger</th><th className="r">BizLens</th><th className="r">Tally</th><th className="r">Difference</th></tr></thead><tbody>{rec.mismatches.map((m: any) => <tr key={m.ledger}><td>{m.ledger}</td><td className="r">{inrFull(m.computed)}</td><td className="r">{inrFull(m.reported)}</td><td className="r neg">{inrFull(m.diff)}</td></tr>)}</tbody></table></div>}
      {rec.unbalancedVouchers > 0 && <p className="sub">{rec.unbalancedVouchers} voucher(s) do not balance in Tally.</p>}
      {rec.excluded.length > 0 && <p className="sub">Not compared: {rec.excluded.join(', ')}, because they include stock valuation.</p>}
    </Panel>}
    {o && <Panel title="From Tally's profit to your profit" sub="BizLens profit can differ from Tally's only by things you chose to leave out.">
      <div className="strip" style={{ ['--cols' as any]: 4 }}><Fig label="Tally net profit" value={inr(o.reconciliation.statementNetProfit)} /><Fig label="Left out by you" value={inr(o.reconciliation.ignored)} sub="costs tagged “leave out”" /><Fig label="BizLens profit" value={inr(o.reconciliation.ownerProfit)} /><Fig label="Unexplained" value={Math.abs(o.reconciliation.difference) < 1 ? 'None' : inr(o.reconciliation.difference)} tone={Math.abs(o.reconciliation.difference) < 1 ? 'good' : 'bad'} /></div>
    </Panel>}
    {tally && <Panel flush title="Recent reads from Tally" right={<button className="btn small" disabled={asked} onClick={syncNow}>{asked ? 'Requested' : 'Read now'}</button>}>
      {c.syncs?.length ? <div className="scroll"><table className="dt plainrows"><thead><tr><th>Started</th><th>Result</th><th>Window</th><th className="r">Vouchers</th><th>Checked</th></tr></thead><tbody>
        {c.syncs.map((s: any) => { const v = s.verification; return <tr key={s.id}><td>{ago(s.started_at)}</td><td><Tag tone={s.status === 'ok' ? 'good' : s.status === 'rejected' || s.status === 'failed' ? 'bad' : ''}>{s.status === 'ok' ? 'Published' : s.status === 'rejected' ? 'Not published' : s.status === 'running' ? 'Reading' : s.status}</Tag></td>
          <td className="small">{dateLabel(s.window_from)} to {dateLabel(s.window_to)}</td><td className="r">{s.vouchers}</td>
          <td className="small muted">{v ? `${v.sentVouchers?.toLocaleString('en-IN') ?? '?'} sent${v.tallyCount != null ? ` of ${v.tallyCount.toLocaleString('en-IN')} in Tally` : ''}${v.gaps ? `, ${v.gaps} gaps` : ''}` : s.note}</td></tr>; })}
      </tbody></table></div> : <Empty2 title="Nothing read yet">Connect the agent below to read your books.</Empty2>}
      <p className="sub" style={{ padding: '0 18px 14px' }}>Each read is held back until it is complete and checked against Tally's own counts. If anything is missing it is rejected, and you keep seeing the last complete read.</p>
    </Panel>}
    {tally && <Panel title="Connect this company's Tally">
      <ol className="stack8" style={{ paddingLeft: 20, margin: 0 }}>
        <li>On the PC where TallyPrime runs, enable the XML server (F1, Settings, Connectivity, port 9000) and open the company.</li>
        <li>Place the BizLens agent (the <code>apps/agent</code> folder, Node.js 22 or later) on that PC and copy <code>settings.example.json</code> to <code>settings.json</code>.</li>
        <li><button className="btn" onClick={gen}>Create a connection key</button> and paste it into <code>settings.json</code>. It is shown once.</li>
        <li>Run <code>start.bat</code>. It reads now and every few hours after that.</li>
      </ol>
      {err && <div style={{ marginTop: 10 }}><Notice tone="bad">{err}</Notice></div>}
      {token && <pre className="keybox">{JSON.stringify({ serverUrl: server, agentToken: token, tallyUrl: 'http://127.0.0.1:9000', tallyCompany: c.tally_company || c.name }, null, 2)}</pre>}
      <p className="sub">The agent only reads from Tally and never writes to it. It is a script you start yourself for now: there is no signed installer, Windows service or automatic update yet.</p>
    </Panel>}
    <Panel title="What the words mean"><How title="Show definitions"><dl className="gloss">{GLOSSARY.map(([k, d]) => <div key={k}><dt>{k}</dt><dd>{d}</dd></div>)}</dl></How></Panel>
  </Page>;
}
