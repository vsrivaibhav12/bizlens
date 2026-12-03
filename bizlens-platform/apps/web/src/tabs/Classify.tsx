import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Badge, Card, Money, Notice, Traced } from '../ui';
import { pct } from '../fmt';

const CLASSES: [string, string][] = [['variable', 'Variable — moves with sales'], ['fixed', 'Fixed — same every month'], ['semi', 'Semi-variable — partly both'], ['interest', 'Interest'], ['depreciation', 'Depreciation (non-cash)'], ['ignore', 'Ignore']];

export function Classify({ a, c, staff, reload }: TabProps) {
  const [busy, setBusy] = useState('');
  const rows: any[] = a.classification;
  const save = async (ledger: string, cls: string, varShare?: number) => { setBusy(ledger); await api(`/api/companies/${c.id}/classification`, { method: 'PUT', body: { ledger, cls, varShare } }); await reload(); setBusy(''); };
  const reset = async (ledger: string) => { setBusy(ledger); await api(`/api/companies/${c.id}/classification`, { method: 'PUT', body: { ledger, cls: 'fixed', reset: true } }); await reload(); setBusy(''); };
  const low = rows.filter((r) => r.source === 'auto' && r.confidence < 0.7).length;
  return <div className="stack">
    <Notice tone={low ? 'warn' : ''}>Tally doesn’t say which costs are fixed and which move with sales — BizLens works it out from how each ledger behaved month by month. {low ? `${low} ledger${low > 1 ? 's are' : ' is'} a judgement call; please confirm ${low > 1 ? 'them' : 'it'}. ` : ''}Break-even, margin of safety and every simulation depend on this split.</Notice>
    <Card title="Cost ledgers"><div className="scroll"><table><thead><tr><th>Ledger</th><th className="r">Total</th><th>Treat as</th><th>Confidence</th><th>Why</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.ledger}><td><Traced ledger={r.ledger}>{r.ledger}</Traced><div className="small muted">{r.kind.replace(/_/g, ' ')}</div></td><td className="r"><Money v={r.total} /></td>
        <td>{staff ? <select disabled={busy === r.ledger} value={r.cls} onChange={(e) => save(r.ledger, e.target.value, e.target.value === 'semi' ? r.varShare ?? 0.5 : undefined)}>{CLASSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> : r.cls}
          {r.cls === 'semi' && staff && <div className="small" style={{ marginTop: 4 }}>Variable share <input style={{ width: 60 }} defaultValue={Math.round((r.varShare ?? 0.5) * 100)} onBlur={(e) => save(r.ledger, 'semi', Math.max(0, Math.min(1, Number(e.target.value) / 100)))} />%</div>}</td>
        <td>{r.source === 'override' ? <Badge tone="info">Confirmed by advisor</Badge> : <Badge tone={r.confidence >= 0.7 ? 'good' : 'warn'}>{pct(r.confidence, 0)}</Badge>}{r.source === 'override' && staff && <button className="link small" style={{ marginLeft: 8 }} onClick={() => reset(r.ledger)}>reset</button>}</td>
        <td className="small muted">{r.reason}</td></tr>)}
    </tbody></table></div></Card>
  </div>;
}
