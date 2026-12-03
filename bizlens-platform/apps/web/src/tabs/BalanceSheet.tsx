import { Fragment, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { TabProps } from '../pages/Workspace';
import { Badge, Card, Delta, Kpi, Money, Notice, Section, Stat, Traced } from '../ui';
import { days, inr, pct } from '../fmt';
import { HealthCards } from './common';
import { Customers } from './Customers';
import { Stock } from './Stock';
import { Bank } from './Bank';

const ASSETS: [string, string][] = [['cash', 'Cash'], ['bank', 'Bank'], ['receivables', 'Receivables'], ['inventory', 'Inventory'], ['otherCurrentAssets', 'Other current assets'], ['loansAdvances', 'Loans & advances'], ['supplierAdvances', 'Supplier advances'], ['fixedAssets', 'Fixed assets'], ['investments', 'Investments'], ['otherAssets', 'Other assets']];
const LIABS: [string, string][] = [['payables', 'Payables'], ['dutiesTaxes', 'Duties & taxes'], ['otherCurrentLiabilities', 'Other current liabilities'], ['provisions', 'Provisions'], ['shortTermBorrowings', 'Short-term borrowings'], ['longTermBorrowings', 'Long-term borrowings'], ['customerAdvances', 'Customer advances'], ['equity', 'Capital & reserves'], ['profitToDate', 'Profit to date']];

export function BalanceSheet(props: TabProps) {
  const { a, c } = props;
  const b = a.bs, wc = a.wc, hist: any[] = props.hist ?? [];
  const last = hist[hist.length - 1], prev = hist[hist.length - 4];
  return <div className="stack">
    {Math.abs(b.imbalance) > 1
      ? <Notice tone="bad">The balance sheet is out by {inr(Math.abs(b.imbalance))}. A ledger probably sits in a group BizLens could not classify — see <a href={`#/c/${c.id}/data`}>Data &amp; trust</a>.</Notice>
      : <Notice tone="good">Assets equal liabilities plus capital — the books balance as of {b.asOf}.</Notice>}
    <div className="grid g4">
      <Kpi label="Cash & bank" value={inr(b.cash + b.bank)} spark={hist.map((h) => h.cash)} delta={last && prev && <Delta cur={last.cash} prev={prev.cash} label="vs 3 mo ago" />} sub={a.report.health.cashRunway != null ? `${a.report.health.cashRunway.toFixed(1)} months of fixed costs` : undefined} />
      <Kpi label="Owed to you" value={inr(b.receivables)} sub={`${days(wc.dso)} to collect`} delta={last && prev && <Delta cur={last.dso} prev={prev.dso} goodWhenUp={false} label="days vs 3 mo ago" />} />
      <Kpi label="You owe suppliers" value={inr(b.payables)} sub={`${days(wc.dpo)} to pay`} />
      <Kpi label="Net worth" value={inr(a.report.bs.realNetworth)} sub={`Debt ${inr(a.report.bs.totalDebt)} · equity ${inr(b.equity)}`} />
    </div>

    <HealthCards view={a.healthView} />

    <div className="grid g2">
      <Card title="Cash cycle" right={<span className="sub">{inr(wc.cashLocked)} locked in operations</span>}>
        <div className="grid g3" style={{ gap: 10 }}><Stat label="Collect" value={days(wc.dso)} /><Stat label="Stock" value={days(wc.dio)} /><Stat label="Pay" value={days(wc.dpo)} /></div>
        <p className="sub" style={{ margin: '10px 0 0' }}>Holding that cash costs about {inr(wc.financingCostPerMonth)} a month at your current borrowing rate <Badge>{(wc.debtRate * 100).toFixed(1)}% p.a.</Badge></p>
      </Card>
      <Card title="Cash you could free up">
        <table><tbody>
          <tr><td>Collect 5 days faster</td><td className="r"><Money v={wc.cashFreed.dso5} /></td></tr><tr><td>Collect 10 days faster</td><td className="r"><Money v={wc.cashFreed.dso10} /></td></tr>
          <tr><td>Hold 5 days less stock</td><td className="r"><Money v={wc.cashFreed.dio5} /></td></tr><tr><td>Pay suppliers 5 days later</td><td className="r"><Money v={wc.cashFreed.dpo5} /></td></tr>
        </tbody></table>
      </Card>
    </div>

    <Section open title="Balance sheet statement" sub="Click a line to see the ledgers behind it" right={<span className="sub">as of {b.asOf}</span>}>
      <div className="grid g2" style={{ gap: 28 }}>
        <Side title="What the business owns" rows={ASSETS} b={b} total={b.totalAssets} totalLabel="Total assets" />
        <Side title="What it owes and the owners’ stake" rows={LIABS} b={b} total={b.totalLiabilities + b.equity} totalLabel="Total" />
      </div>
    </Section>
    <Section title="Customers & receivables" sub={`${inr(a.customers.totalOutstanding)} outstanding · ${inr(a.customers.totalOverdue)} overdue`}><Customers {...props} /></Section>
    {a.stock?.available && <Section title="Inventory & stock ageing" sub={`${inr(a.stock.totalValue)} in stock · ${pct(a.stock.deadShare, 0)} not moving`}><Stock {...props} /></Section>}
    <Section title="Bank readiness" sub={`Drawing power ${inr(a.bank.drawingPower.total)} · DSCR ${a.bank.dscr.value != null ? a.bank.dscr.value.toFixed(2) : '—'}`}><Bank {...props} /></Section>
  </div>;
}

function Side({ title, rows, b, total, totalLabel }: { title: string; rows: [string, string][]; b: any; total: number; totalLabel: string }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return <div><h3 style={{ marginBottom: 6 }}>{title}</h3><table className="tree"><tbody>
    {rows.filter(([k]) => Math.abs(b[k] ?? 0) > 0.5).map(([k, label]) => {
      const L: any[] = b.lines?.[k] ?? []; const isOpen = !!open[k]; const can = L.length > 0;
      return <Fragment key={k}>
        <tr className={`${can ? 'g' : ''} ${isOpen ? 'open' : ''}`} style={can ? undefined : { cursor: 'default' }} onClick={() => can && setOpen({ ...open, [k]: !isOpen })}>
          <td style={can ? undefined : { fontWeight: 500, background: 'none', paddingLeft: 36 }}>{can && <ChevronRight className="lu" />}{label}</td><td className="r"><Money v={b[k]} /></td></tr>
        {isOpen && L.map((l) => <tr className="l" key={k + l.ledger}><td><Traced ledger={l.ledger}>{l.ledger}</Traced></td><td className="r"><Money v={Math.abs(l.amount)} /></td></tr>)}
      </Fragment>;
    })}
    <tr className="t"><td>{totalLabel}</td><td className="r"><Money v={total} /></td></tr>
  </tbody></table></div>;
}
