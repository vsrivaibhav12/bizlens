import type { TabProps } from '../pages/Workspace';
import { Badge, Card, Money, Notice, Stat, Traced } from '../ui';
import { days, inr } from '../fmt';

export function BalanceSheet({ a }: TabProps) {
  const b = a.bs, wc = a.wc;
  const A: [string, number, string?][] = [['Cash', b.cash, 'cash'], ['Bank', b.bank, 'cash'], ['Receivables', b.receivables, 'receivables'], ['Inventory', b.inventory, 'inventory'], ['Other current assets', b.otherCurrentAssets], ['Loans & advances', b.loansAdvances], ['Supplier advances', b.supplierAdvances], ['Fixed assets', b.fixedAssets, 'fixed_assets'], ['Investments', b.investments], ['Other assets', b.otherAssets]];
  const L: [string, number, string?][] = [['Payables', b.payables, 'payables'], ['Duties & taxes', b.dutiesTaxes], ['Other current liabilities', b.otherCurrentLiabilities], ['Provisions', b.provisions], ['Short-term borrowings', b.shortTermBorrowings, 'borrowings'], ['Long-term borrowings', b.longTermBorrowings, 'borrowings'], ['Customer advances', b.customerAdvances], ['Capital & reserves', b.equity, 'equity'], ['Profit to date', b.profitToDate]];
  const row = (r: [string, number, string?]) => Math.abs(r[1]) > 0.5 && <tr key={r[0]}><td>{r[2] ? <Traced figure={r[2]} label={r[0]}>{r[0]}</Traced> : r[0]}</td><td className="r"><Money v={r[1]} /></td></tr>;
  return <div className="stack">
    {Math.abs(b.imbalance) > 1 ? <Notice tone="bad">The balance sheet is out by {inr(Math.abs(b.imbalance))}. This usually means a ledger sits in a group BizLens could not classify — see Data &amp; trust.</Notice> : <Notice tone="good">Assets equal liabilities plus capital — the books balance as of {b.asOf}.</Notice>}
    <div className="grid g2">
      <Card title="What the business owns"><table><tbody>{A.map(row)}</tbody><tfoot><tr><td>Total assets</td><td className="r"><Money v={b.totalAssets} /></td></tr></tfoot></table></Card>
      <Card title="What it owes, and the owners’ stake"><table><tbody>{L.map(row)}</tbody><tfoot><tr><td>Total</td><td className="r"><Money v={b.totalLiabilities} /></td></tr></tfoot></table></Card>
    </div>
    <div className="grid g4">
      <Stat label="Days to collect" value={days(wc.dso)} /><Stat label="Days of stock" value={days(wc.dio)} /><Stat label="Days to pay suppliers" value={days(wc.dpo)} />
      <Stat label="Cash cycle" value={days(wc.ccc)} sub={`${inr(wc.cashLocked)} locked in operations`} />
    </div>
    <Card title="Cash you could free up"><div className="grid g4">
      <Stat label="Collect 5 days faster" value={inr(wc.cashFreed.dso5)} /><Stat label="Collect 10 days faster" value={inr(wc.cashFreed.dso10)} /><Stat label="Hold 5 days less stock" value={inr(wc.cashFreed.dio5)} /><Stat label="Pay suppliers 5 days later" value={inr(wc.cashFreed.dpo5)} />
    </div><p className="sub">Holding that cash costs about {inr(wc.financingCostPerMonth)} a month at your current borrowing rate. <Badge>{(wc.debtRate * 100).toFixed(1)}% p.a.</Badge></p></Card>
  </div>;
}
