import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Card, Money, Notice, Stat } from '../ui';
import { inr, num, parseNum, typeInr } from '../fmt';
import { Findings } from './common';

export function Bank({ a, c, staff, reload }: TabProps) {
  const b = a.bank, dp = b.drawingPower, d = b.dscr;
  const cur = c.settings?.bank ?? {};
  const [f, setF] = useState({ sanctionedLimit: cur.sanctionedLimit ? typeInr(String(cur.sanctionedLimit)) : '', stockMargin: String(cur.stockMargin ?? 25), debtorMargin: String(cur.debtorMargin ?? 40) });
  const [saved, setSaved] = useState(false);
  const save = async () => { await api(`/api/companies/${c.id}`, { method: 'PATCH', body: { settings: { bank: { sanctionedLimit: parseNum(f.sanctionedLimit) || undefined, stockMargin: Number(f.stockMargin), debtorMargin: Number(f.debtorMargin) } } } }); setSaved(true); reload(); };
  return <div className="stack">
    <Notice>This is what a bank’s credit officer will look at before renewing or enhancing a working-capital limit. Know your answers before they ask.</Notice>
    <div className="grid g4">
      <Stat label="Drawing power" value={inr(dp.total)} sub="from stock + eligible debtors" /><Stat label="Limit used" value={inr(dp.utilised)} sub={dp.utilisationPct != null ? `${Math.round(dp.utilisationPct)}% of drawing power` : undefined} />
      <Stat label="Headroom" value={dp.headroom != null ? inr(dp.headroom) : '—'} tone={dp.headroom != null && dp.headroom < 0 ? 'bad' : ''} sub={dp.sanctionedLimit ? `Sanctioned ${inr(dp.sanctionedLimit)}` : 'Enter your sanctioned limit'} />
      <Stat label="Debt service cover (DSCR)" value={d.value != null ? num(d.value, 2) : '—'} tone={d.value != null && d.value < 1.25 ? 'warn' : 'good'} sub="Banks usually want 1.25 or more" />
    </div>
    <Findings items={b.findings} companyId={c.id} staff={staff} onTracked={reload} />
    <div className="grid g2">
      <Card title="Drawing power, step by step"><table><tbody>
        <tr><td>Stock</td><td className="r"><Money v={dp.stock} /></td></tr><tr><td>less margin ({dp.stockMargin}%)</td><td className="r">× {(100 - dp.stockMargin)}%</td></tr>
        <tr><td>Debtors under 90 days</td><td className="r"><Money v={dp.eligibleDebtors} /></td></tr><tr><td>less margin ({dp.debtorMargin}%)</td><td className="r">× {(100 - dp.debtorMargin)}%</td></tr>
        {dp.excludedDebtors > 0 && <tr><td className="muted">Debtors over 90 days (not counted)</td><td className="r muted"><Money v={dp.excludedDebtors} /></td></tr>}
        <tr><td className="muted">Creditors funding stock</td><td className="r muted">−<Money v={dp.creditorsForStock} /></td></tr>
      </tbody><tfoot><tr><td>Drawing power</td><td className="r"><Money v={dp.total} /></td></tr></tfoot></table>
        {staff && <details style={{ marginTop: 12 }}><summary className="link">Match your bank’s terms</summary><div className="stack8" style={{ marginTop: 8 }}>
          <label className="f">Sanctioned limit (₹)<input value={f.sanctionedLimit} onChange={(e) => setF({ ...f, sanctionedLimit: typeInr(e.target.value) })} /></label>
          <div className="row"><label className="f grow">Stock margin %<input value={f.stockMargin} onChange={(e) => setF({ ...f, stockMargin: e.target.value })} /></label><label className="f grow">Debtor margin %<input value={f.debtorMargin} onChange={(e) => setF({ ...f, debtorMargin: e.target.value })} /></label></div>
          <div><button className="btn primary" onClick={save}>Save</button> {saved && <span className="pos small">Saved</span>}</div></div></details>}
      </Card>
      <Card title="Can you service your debt?"><table><tbody>
        <tr><td>Profit after tax (approx.)</td><td className="r"><Money v={d.pat} /></td></tr><tr><td>+ Depreciation</td><td className="r"><Money v={d.depreciation} /></td></tr><tr><td>+ Interest</td><td className="r"><Money v={d.interest} /></td></tr>
        <tr><td><b>Available to pay lenders</b></td><td className="r"><b><Money v={d.ebitda} /></b></td></tr>
        <tr><td>Interest + principal due</td><td className="r"><Money v={d.obligations} /></td></tr></tbody></table>
        {d.annualised && <p className="sub">Annualised from {a.months} months of data.</p>}
        {b.loans.length > 0 && <><h3 style={{ margin: '14px 0 6px' }}>Loans</h3><table><thead><tr><th>Loan</th><th className="r">Balance</th><th className="r">Repaid</th><th className="r">Months left</th></tr></thead><tbody>{b.loans.map((l: any) => <tr key={l.ledger}><td>{l.ledger}</td><td className="r"><Money v={l.balance} /></td><td className="r"><Money v={l.repaidInPeriod} /></td><td className="r">{l.monthsToClear != null ? Math.round(l.monthsToClear) : '—'}</td></tr>)}</tbody></table></>}
      </Card>
    </div>
  </div>;
}
