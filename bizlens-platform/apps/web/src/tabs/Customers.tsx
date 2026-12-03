import { useMemo, useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { Chart, COLORS } from '../chart';
import { dateLabel, inr, pct } from '../fmt';
import { Est, Fig, How, Page, Panel, Strip, Tabs, Tag, Empty2 } from '../kit';
import { Drawer, Notice, useTrace } from '../ui';

const METHOD: Record<string, string> = { 'bill-reference': 'Bill-wise', fifo: 'Estimated (oldest bill first)', mixed: 'Mostly bill-wise' };
const riskTone: Record<string, string> = { low: 'good', medium: 'warn', high: 'bad' };

export function Customers({ a }: TabProps) {
  const cu = a.customers, trace = useTrace();
  const [sel, setSel] = useState<any>(null);
  const [sort, setSort] = useState<'sales' | 'outstanding' | 'overdue' | 'days'>('sales');
  const rows: any[] = useMemo(() => [...cu.rows].sort((x, y) => sort === 'days' ? (y.avgDaysToPay ?? -1) - (x.avgDaysToPay ?? -1) : y[sort] - x[sort]), [cu.rows, sort]);
  if (!cu.rows.length) return <Page title="Customers"><Empty2 title="No customer sales found">Customer figures appear once sales vouchers name a party.</Empty2></Page>;
  const top = [...cu.rows].sort((x: any, y: any) => y.sales - x.sales).slice(0, 10);
  const conc = {
    grid: { left: 8, right: 16, top: 8, bottom: 8, containLabel: true }, xAxis: { type: 'value', axisLabel: { show: false }, splitLine: { show: false } },
    yAxis: { type: 'category', inverse: true, data: top.map((r: any) => r.name), axisLabel: { color: '#121a2a', fontSize: 12, width: 130, overflow: 'truncate' } },
    tooltip: { trigger: 'item', formatter: (p: any) => `<b>${top[p.dataIndex].name}</b><br/>Sales ${inr(top[p.dataIndex].sales)} · ${pct(top[p.dataIndex].shareOfSales, 1)} of all sales` },
    series: [{ type: 'bar', barMaxWidth: 16, data: top.map((r: any) => ({ value: r.sales, itemStyle: { color: r.shareOfSales > 0.25 ? COLORS.fix : '#9fb4cc', borderRadius: [0, 4, 4, 0] } })), label: { show: true, position: 'right', color: '#5d6b82', formatter: (p: any) => pct(top[p.dataIndex].shareOfSales, 0) } }]
  };
  const unattr = cu.totalSales > 0 ? cu.unattributedSales / cu.totalSales : 0;
  const rec = cu.reconciliation;
  return <Page title="Customers" sub="Who you sell to, how fast they pay, and what each one is really worth after the cost of waiting.">
    <Strip cols={4}>
      <Fig label="Owed to you" value={inr(cu.totalOutstanding)} sub={rec.matched ? 'Matches your receivable ledgers' : `Differs from ledgers by ${inr(Math.abs(rec.difference))}`} onClick={() => trace.figure('receivables', 'Owed to you')} />
      <Fig label="Past due" value={inr(cu.totalOverdue)} tone={cu.totalOverdue > cu.totalOutstanding * 0.4 ? 'warn' : ''} sub={cu.totalOutstanding > 0 ? `${Math.round((cu.totalOverdue / cu.totalOutstanding) * 100)}% of what is owed` : undefined} />
      <Fig label="Biggest customer" value={pct(cu.concentration.top1, 0)} sub="of sales" tone={cu.concentration.top1 > 0.3 ? 'warn' : ''} />
      <Fig label="Top 5 customers" value={pct(cu.concentration.top5, 0)} sub="of sales" tone={cu.concentration.top5 > 0.7 ? 'warn' : ''} />
    </Strip>
    {!rec.matched && <Notice tone="warn">Customer dues add up to {inr(rec.computed)} but your receivable ledgers show {inr(rec.ledgerBalance)}. The gap is usually advances or opening balances not matched to bills. The numbers below are still the best match from your bills.</Notice>}
    {unattr > 0.02 && <Notice>{pct(unattr, 0)} of sales ({inr(cu.unattributedSales)}) are cash or counter sales with no named customer. They count in the percentages above.</Notice>}
    <div className="split2">
      <Panel title="Where your sales come from" sub="Orange means one customer is over a quarter of sales."><Chart height={Math.max(220, top.length * 30)} option={conc} label="Top customers by sales" onClick={(p) => setSel(top[p.dataIndex])} /></Panel>
      <Panel title="What to take from this">
        <ul className="plain">{cu.findings.slice(0, 5).map((f: any) => <li key={f.id}><b>{f.title}</b><br /><span className="muted">{f.detail}</span>{f.action && <><br /><span className="do">{f.action}</span></>}</li>)}{!cu.findings.length && <li className="muted">Nothing stands out. Payment behaviour is steady.</li>}</ul>
        <How><p>Days to pay come from Tally bill references where they exist. Receipts without a reference are matched to the oldest open invoice and marked <em>Estimated</em>.</p><p>Net contribution = sales × contribution margin − the cost of waiting for payment at your financing rate. A customer who pays late can be worth less than a smaller one who pays on time.</p></How>
      </Panel>
    </div>
    <Panel flush title="All customers" sub="Click a customer to see the bills and receipts behind the numbers." right={<Tabs value={sort} onChange={setSort} options={[['sales', 'Sales'], ['outstanding', 'Owed'], ['overdue', 'Past due'], ['days', 'Days to pay']]} />}>
      <div className="scroll"><table className="dt"><thead><tr><th>Customer</th><th className="r">Sales</th><th className="r">Owed</th><th className="r">Past due</th><th className="r">Days to pay</th><th className="r">Worth to you</th><th>Watch</th></tr></thead><tbody>
        {rows.slice(0, 80).map((r) => <tr key={r.name} onClick={() => setSel(r)}>
          <td className="nm">{r.name}<span className="sm">{pct(r.shareOfSales, 1)} of sales · {r.invoices} invoices</span></td>
          <td className="r">{inr(r.sales)}</td><td className="r">{inr(r.outstanding)}</td><td className="r">{r.overdue > 0 ? inr(r.overdue) : '—'}</td>
          <td className="r">{r.avgDaysToPay != null ? <>{Math.round(r.avgDaysToPay)} d{r.method === 'fifo' && <> <Est title="Matched oldest-bill-first because Tally had no bill references">Est.</Est></>}</> : '—'}</td>
          <td className="r">{inr(r.netContribution)}{r.marginEstimated && <> <Est title="Margin uses your business-wide cost ratio because item costs were not available">Est.</Est></>}</td>
          <td><Tag tone={riskTone[r.risk]}>{r.risk === 'high' ? 'Higher risk' : r.risk === 'medium' ? 'Keep an eye' : 'Fine'}</Tag></td></tr>)}
      </tbody></table></div>
    </Panel>
    {sel && <Drawer title={sel.name} onClose={() => setSel(null)}><CustomerDetail r={sel} /></Drawer>}
  </Page>;
}

function CustomerDetail({ r }: { r: any }) {
  const trace = useTrace();
  return <div className="stack">
    <Strip cols={2}><Fig label="Sales" value={inr(r.sales)} sub={`${pct(r.shareOfSales, 1)} of all sales`} /><Fig label="Owed now" value={inr(r.outstanding)} sub={r.overdue > 0 ? `${inr(r.overdue)} past due` : 'Nothing past due'} tone={r.overdue > 0 ? 'warn' : ''} />
      <Fig label="Usually pays in" value={r.avgDaysToPay != null ? `${Math.round(r.avgDaysToPay)} days` : '—'} sub={`Agreed ${r.creditPeriod} days${r.trendDays != null ? ` · ${r.trendDays > 3 ? 'getting slower' : r.trendDays < -3 ? 'getting faster' : 'steady'}` : ''}`} />
      <Fig label="Worth after waiting" value={inr(r.netContribution)} sub={`${inr(r.contribution)} contribution − ${inr(r.creditCost)} cost of waiting`} /></Strip>
    <p className="sub"><Tag>{METHOD[r.method]}</Tag> {r.billShare < 1 && r.method !== 'bill-reference' && <>{Math.round(r.billShare * 100)}% of payments were matched using Tally bill references; the rest by oldest bill first. </>}{r.onAccount > 0 && <>{inr(r.onAccount)} was received on account and is not matched to any invoice. </>}{r.returns > 0 && <>Returns of {inr(r.returns)} are netted off sales.</>}</p>
    {r.riskReasons.length > 0 && <Notice tone={r.risk === 'high' ? 'bad' : 'warn'}>{r.riskReasons.join(' · ')}</Notice>}
    {r.suggestedCreditLimit > 0 && <p className="sub">Suggested credit limit: <b>{inr(r.suggestedCreditLimit)}</b>, based on what they usually owe and how fast they pay.</p>}
    <h4>Open bills</h4>
    {r.openInvoices.length ? <table className="dt plainrows"><thead><tr><th>Bill</th><th>Date</th><th className="r">Open</th><th className="r">Age</th></tr></thead><tbody>{r.openInvoices.slice(0, 12).map((b: any) => <tr key={b.ref + b.date} onClick={() => b.voucherId && trace.voucher(b.voucherId)}><td>{b.ref}</td><td>{dateLabel(b.date)}</td><td className="r">{inr(b.open)}</td><td className="r">{b.daysOld} d</td></tr>)}</tbody></table> : <p className="muted">No open bills.</p>}
    <h4>Recent receipts</h4>
    {r.recentReceipts.length ? <table className="dt plainrows"><thead><tr><th>Date</th><th className="r">Amount</th><th>Matched by</th></tr></thead><tbody>{r.recentReceipts.slice(0, 10).map((b: any) => <tr key={b.voucherId} onClick={() => trace.voucher(b.voucherId)}><td>{dateLabel(b.date)}</td><td className="r">{inr(b.amount)}</td><td>{b.byRef ? 'Bill reference' : <Est>Estimated</Est>}</td></tr>)}</tbody></table> : <p className="muted">No receipts in the period.</p>}
    <button className="btn small" onClick={() => trace.ledger(r.name)}>See every voucher for {r.name}</button>
  </div>;
}
