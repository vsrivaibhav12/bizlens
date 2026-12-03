import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { ago, dateLabel, inrFull } from '../fmt';
import { Badge, Card, Notice, Stat } from '../ui';

export function DataTrust({ a, c, staff, reload }: TabProps) {
  const [token, setToken] = useState('');
  const [err, setErr] = useState('');
  const rec = a && !a.empty ? a.reconcile : null;
  const gen = async () => { setErr(''); try { setToken((await api(`/api/companies/${c.id}/agent-token`, { body: { label: 'Office PC' } })).token); } catch (e: any) { setErr(e.message); } };
  const server = window.location.origin;
  const agentAlive = c.agentLastSeen && Date.now() - Date.parse(c.agentLastSeen) < 5 * 60 * 1000;
  return <div className="stack">
    {rec && <Card title="Can you trust these numbers?">
      <div className="grid g4"><Stat label="Reconciliation" value={rec.status === 'verified' ? '✓ Verified' : rec.status === 'differences' ? 'Differences' : 'Not possible'} tone={rec.status === 'verified' ? 'good' : rec.status === 'differences' ? 'bad' : ''} />
        <Stat label="Ledgers matched" value={`${rec.matched} / ${rec.checked}`} sub="vs Tally’s own closing balances" /><Stat label="Unbalanced vouchers" value={rec.unbalancedVouchers} tone={rec.unbalancedVouchers ? 'warn' : ''} /><Stat label="Data window" value={`${a.months} months`} sub={`${dateLabel(a.from)} → ${dateLabel(a.to)}`} /></div>
      <p className="sub" style={{ marginTop: 10 }}>BizLens rebuilds every ledger’s closing balance from the individual vouchers and compares it with the figure TallyPrime itself reports. Where they agree, every number on screen can be traced to a voucher. {rec.excluded.length > 0 && <>Not compared: {rec.excluded.join(', ')} (they include stock valuation).</>}</p>
      {rec.mismatches.length > 0 && <table style={{ marginTop: 8 }}><thead><tr><th>Ledger</th><th className="r">BizLens</th><th className="r">Tally</th><th className="r">Difference</th></tr></thead><tbody>{rec.mismatches.map((m: any) => <tr key={m.ledger}><td>{m.ledger}</td><td className="r">{inrFull(m.computed)}</td><td className="r">{inrFull(m.reported)}</td><td className="r neg">{inrFull(m.diff)}</td></tr>)}</tbody></table>}
    </Card>}
    <Card title="Connection to TallyPrime" right={<Badge tone={agentAlive ? 'good' : 'warn'}>{agentAlive ? 'Agent online' : c.agentLastSeen ? `Agent last seen ${ago(c.agentLastSeen)}` : 'Agent not connected'}</Badge>}>
      <table><thead><tr><th>Started</th><th>Result</th><th>Window</th><th className="r">Vouchers</th><th>Note</th></tr></thead><tbody>
        {c.syncs.map((s: any) => <tr key={s.id}><td>{ago(s.started_at)}</td><td><Badge tone={s.status === 'ok' ? 'good' : s.status === 'failed' ? 'bad' : 'info'}>{s.status}</Badge></td><td className="small">{dateLabel(s.window_from)} → {dateLabel(s.window_to)}</td><td className="r">{s.vouchers}</td><td className="small muted">{s.note}</td></tr>)}
        {!c.syncs.length && <tr><td colSpan={5} className="muted">No sync has run yet.</td></tr>}
      </tbody></table>
    </Card>
    {staff && <Card title="Connect (or reconnect) this company's Tally">
      <ol className="stack8" style={{ paddingLeft: 20, margin: 0 }}>
        <li>On the PC where TallyPrime runs, enable <b>ODBC / XML server</b> in Tally (F1 → Settings → Connectivity → Client/Server, port 9000) and open the company.</li>
        <li>Install the BizLens agent there (Node.js 22+, the <code>apps/agent</code> folder) and copy <code>settings.example.json</code> to <code>settings.json</code>.</li>
        <li><button className="btn" onClick={gen}>Create a connection key</button> and paste it into <code>settings.json</code> as shown below. The key is shown only once.</li>
        <li>Run <code>start.bat</code>. The agent syncs now and then every few hours; press “Sync now” at the top for an immediate refresh.</li>
      </ol>
      {err && <div style={{ marginTop: 10 }}><Notice tone="bad">{err}</Notice></div>}
      {token && <pre style={{ background: '#f4f3ee', padding: 12, borderRadius: 8, overflow: 'auto' }}>{JSON.stringify({ serverUrl: server, agentToken: token, tallyUrl: 'http://127.0.0.1:9000', tallyCompany: c.tally_company || c.name }, null, 2)}</pre>}
      <p className="sub">The agent only reads from Tally. It never writes to Tally, and it stores nothing on that PC.</p>
    </Card>}
  </div>;
}
