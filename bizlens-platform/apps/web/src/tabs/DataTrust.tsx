import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api, getToken } from '../api';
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
  const [token, setToken] = useState(''), [err, setErr] = useState(''), [asked, setAsked] = useState(false), [pair, setPair] = useState<{ code: string; expiresAt: string } | null>(null);
  const tally = c.source === 'tally';
  const rec = a && !a.empty ? a.reconcile : null;
  const o = a && !a.empty ? a.owner : null;
  const gen = async () => { setErr(''); try { setToken((await api(`/api/companies/${c.id}/agent-token`, { body: { label: 'Office PC' } })).token); } catch (e: any) { setErr(e.message); } };
  const makeCode = async () => { setErr(''); try { setPair(await api(`/api/companies/${c.id}/pairing-code`, { body: {} })); } catch (e: any) { setErr(e.message); } };
  const download = async () => {
    setErr('');
    try {
      const res = await fetch('/agent/bizlens-agent.zip', { headers: { authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `Download failed (${res.status})`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a'); a.href = url; a.download = 'bizlens-agent.zip'; a.click(); URL.revokeObjectURL(url);
    } catch (e: any) { setErr(e.message); }
  };
  const syncNow = async () => { await api(`/api/companies/${c.id}/sync-request`, { body: {} }); setAsked(true); reload(); };
  const alive = c.agentLastSeen && Date.now() - Date.parse(c.agentLastSeen) < 5 * 60 * 1000;
  const last = c.syncs?.[0], lastOk = c.syncs?.find((s: any) => s.status === 'ok');
  const server = window.location.origin;
  return <Page title="Data & trust">
    {tally && <Strip cols={4}>
      <Fig label="Last verified read" value={lastOk ? ago(lastOk.finished_at ?? lastOk.started_at) : 'None yet'} tone={last?.status === 'rejected' ? 'warn' : ''} sub={last?.status === 'rejected' ? 'The newest read was not published' : lastOk ? `${(lastOk.vouchers ?? 0).toLocaleString('en-IN')} vouchers` : undefined} />
      <Fig label="Agent" value={alive ? 'Online' : c.agentLastSeen ? 'Offline' : 'Not connected'} tone={alive ? 'good' : 'warn'} sub={c.agentLastSeen ? `last seen ${ago(c.agentLastSeen)}` : undefined} />
      <Fig label="Reconciliation" value={rec ? (rec.status === 'verified' ? 'Verified' : rec.status === 'differences' ? 'Differences' : 'Not possible') : 'n/a'} tone={rec?.status === 'verified' ? 'good' : rec?.status === 'differences' ? 'bad' : ''} sub={rec ? `${rec.matched} of ${rec.checked} ledgers match Tally` : undefined} />
      <Fig label="Data window" value={a && !a.empty ? `${Math.round(a.months)} months` : 'n/a'} sub={a && !a.empty ? `${dateLabel(a.from)} to ${dateLabel(a.to)}` : undefined} />
    </Strip>}
    {last?.status === 'rejected' && <Notice tone="warn"><b>The latest read from Tally was not published.</b> Your numbers are still from the last complete read ({lastOk ? ago(lastOk.started_at) : 'none'}).<ul style={{ margin: '6px 0 0' }}>{(last.reasons ?? []).map((r: any) => <li key={r.code}>{r.message}</li>)}</ul></Notice>}
    {rec && <Panel title="Do the numbers match Tally?" sub="BizLens rebuilds every ledger's closing balance from its vouchers and compares it with the figure Tally itself reports.">
      {rec.mismatches.length === 0 ? <p style={{ margin: 0 }}>Every ledger checked matches. Each number on screen can be traced to its vouchers.</p>
        : <div className="scroll"><table className="dt plainrows"><thead><tr><th>Ledger</th><th className="r">BizLens</th><th className="r">Tally</th><th className="r">Difference</th></tr></thead><tbody>{rec.mismatches.map((m: any) => <tr key={m.ledger}><td>{m.ledger}</td><td className="r">{inrFull(m.computed)}</td><td className="r">{inrFull(m.reported)}</td><td className="r neg">{inrFull(m.diff)}</td></tr>)}</tbody></table></div>}
      {rec.unbalancedVouchers > 0 && <p className="sub">{rec.unbalancedVouchers} voucher(s) do not balance in Tally.</p>}
      {rec.excluded.length > 0 && <p className="sub">Not compared: {rec.excluded.join(', ')}, because they include stock valuation.</p>}
    </Panel>}
    {o && <Panel title="Tally's profit and yours" sub="BizLens profit can differ from Tally's only by things you chose to leave out.">
      <div className="strip" style={{ ['--cols' as any]: 4 }}><Fig label="Tally net profit" value={inr(o.reconciliation.statementNetProfit)} /><Fig label="Left out by you" value={inr(o.reconciliation.ignored)} sub="costs tagged “leave out”" /><Fig label="BizLens profit" value={inr(o.reconciliation.ownerProfit)} /><Fig label="Unexplained" value={Math.abs(o.reconciliation.difference) < 1 ? 'None' : inr(o.reconciliation.difference)} tone={Math.abs(o.reconciliation.difference) < 1 ? 'good' : 'bad'} /></div>
    </Panel>}
    {tally && <Panel flush title="Recent reads from Tally" right={<button className="btn small" disabled={asked} onClick={syncNow}>{asked ? 'Requested' : 'Read now'}</button>}>
      {c.syncs?.length ? <div className="scroll"><table className="dt plainrows"><thead><tr><th>Started</th><th>Result</th><th>Window</th><th className="r">Vouchers</th><th>Checked</th></tr></thead><tbody>
        {c.syncs.map((s: any) => { const v = s.verification; return <tr key={s.id}><td>{ago(s.started_at)}</td><td><Tag tone={s.status === 'ok' ? 'good' : s.status === 'rejected' || s.status === 'failed' ? 'bad' : ''}>{s.status === 'ok' ? 'Published' : s.status === 'rejected' ? 'Not published' : s.status === 'running' ? 'Reading' : s.status}</Tag></td>
          <td className="small">{dateLabel(s.window_from)} to {dateLabel(s.window_to)}</td><td className="r">{s.vouchers}</td>
          <td className="small muted">{v ? `${v.sentVouchers?.toLocaleString('en-IN') ?? '?'} sent${v.tallyCount != null ? ` of ${v.tallyCount.toLocaleString('en-IN')} in Tally` : ''}${Array.isArray(v.gaps) ? (v.gaps.length ? `, ${v.gaps.length} gap${v.gaps.length > 1 ? 's' : ''}` : '') : v.gaps ? `, ${v.gaps} gaps` : ''}` : s.note}</td></tr>; })}
      </tbody></table></div> : <Empty2 title="Nothing read yet">Connect the agent below to read your books.</Empty2>}
      <p className="sub" style={{ padding: '0 18px 14px' }}>Each read is held back until it is complete and checked against Tally's own counts. If anything is missing it is rejected, and you keep seeing the last complete read.</p>
    </Panel>}
    {tally && <Panel title="Connect Tally">
      <ol className="stack8" style={{ paddingLeft: 20, margin: 0 }}>
        <li>In TallyPrime on the office PC, turn on the XML server (F1, Settings, Connectivity, port 9000) and open your companies.</li>
        <li><button className="btn" onClick={download}>Download the agent</button> and unzip it on that PC. No install and no admin rights.</li>
        <li>Open <b>BizLens Agent.cmd</b>. A setup page opens in your browser.</li>
        <li><button className="btn" onClick={makeCode}>Create pairing code</button> and type it into the setup page next to this company.</li>
      </ol>
      {err && <div style={{ marginTop: 10 }}><Notice tone="bad">{err}</Notice></div>}
      {pair && <div className="pair"><div className="pair-code">{pair.code}</div><div className="sub">BizLens address for the setup page: <b>{server}</b>. Use the code within 15 minutes, until {new Date(pair.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. It works once.</div></div>}
      <p className="sub">The agent only reads from Tally and never writes to it. One agent can connect several companies: create a code in each BizLens company.</p>
      <How title="Advanced: connect with a key instead">
        <p className="sub">For servers and scripts. Put the key in <code>settings.json</code>. It is shown once.</p>
        <button className="btn" onClick={gen}>Create a connection key</button>
        {token && <pre className="keybox">{JSON.stringify({ serverUrl: server, agentToken: token, tallyUrl: 'http://127.0.0.1:9000', tallyCompany: c.tally_company || c.name }, null, 2)}</pre>}
      </How>
    </Panel>}
    <Panel title="What the words mean"><How title="Show definitions"><dl className="gloss">{GLOSSARY.map(([k, d]) => <div key={k}><dt>{k}</dt><dd>{d}</dd></div>)}</dl></How></Panel>
  </Page>;
}
