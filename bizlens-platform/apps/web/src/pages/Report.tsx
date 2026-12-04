import { useEffect, type ReactNode } from 'react';
import { api } from '../api';
import { Chart, COLORS, waterfall } from '../chart';
import { Notice, Spinner, useLoad } from '../ui';
import { dateLabel, inr, monthLabel, pct } from '../fmt';

/**
 * Business Review: a print-ready A4 report written for the owner. It renders outside the app shell so the
 * screen preview matches the printout. There is deliberately no statement-style P&L or balance sheet here.
 */
const SEV: Record<string, string> = { critical: 'Act now', warning: 'Watch', info: 'Note', positive: 'Strength' };
const CW = 680;

export function Report({ id, query, me }: { id: number; query: URLSearchParams; me: any }) {
  const qs = new URLSearchParams(); if (query.get('from')) qs.set('from', query.get('from')!); if (query.get('to')) qs.set('to', query.get('to')!);
  const co = useLoad<any>(() => api(`/api/companies/${id}`), [id]);
  const an = useLoad<any>(() => api(`/api/companies/${id}/analysis?${qs}`), [id, qs.toString()]);
  const hm = useLoad<any>(() => api(`/api/companies/${id}/home`), [id]);
  const gl = useLoad<any>(() => api(`/api/companies/${id}/goals`), [id]);
  const ready = !!(co.data && an.data && !an.data.empty && hm.data?.home);

  useEffect(() => {
    if (!ready) return;
    const prev = document.title;
    document.title = `BizLens - ${co.data.name}${an.data.from ? ` - ${an.data.from} to ${an.data.to}` : ''}`.replace(/[\\/:*?"<>|]/g, '-');
    return () => { document.title = prev; };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = async () => { await document.fonts?.ready; window.print(); };
  const back = `#/c/${id}/home`;
  if (co.loading || an.loading || hm.loading || gl.loading) return <Spinner />;
  const err = co.error || an.error || hm.error;
  if (err) return <div style={{ padding: 30 }}><Notice tone="bad">{err}</Notice></div>;
  if (!ready) return <div style={{ padding: 30 }}><Notice tone="warn">There is no verified data to report on yet.</Notice><p><a href={back}>Back</a></p></div>;

  const c = co.data, a = an.data, h = hm.data.home, tally = a.mode === 'tally';
  if (!tally) return <div style={{ padding: 30 }}><Notice tone="warn">The Business Review needs data read from Tally. For typed-in figures, use Home and Decisions.</Notice><p><a href={back}>Back</a></p></div>;
  const o = a.owner, om = a.ownerMonthly, rc = a.reconcile, g = h.glance, cu = a.customers, st = a.stock, pr = a.products, c13 = a.cash13;
  const pm = (v: number) => v / o.months;
  const goals: any[] = (gl.data?.goals ?? []).filter((x: any) => x.state === 'active');
  const period = `${dateLabel(a.from)} to ${dateLabel(a.to)}`;
  const concerns = [...(h.attention ?? [])];
  const steps = [{ name: 'Sales', value: o.sales, color: COLORS.grey, total: true }, { name: 'Variable costs', value: -o.variable, color: COLORS.var }, { name: 'Contribution', value: o.contribution, color: COLORS.brand, total: true }, { name: 'Fixed costs', value: -o.fixed, color: COLORS.fix }, ...(o.otherIncome ? [{ name: 'Other income', value: o.otherIncome, color: COLORS.other }] : []), ...(o.tax ? [{ name: 'Tax', value: -o.tax, color: COLORS.tax }] : []), { name: 'Profit', value: o.profit, color: o.profit >= 0 ? COLORS.profit : COLORS.red, total: true }];

  return <div className="report-wrap">
    <div className="report-bar no-print">
      <a className="btn" href={back}>Back to BizLens</a><span className="grow" />
      <span className="sub">Choose “Save as PDF” in the print dialog and turn on “Background graphics”.</span>
      <button className="btn primary" onClick={download}>Download PDF</button>
    </div>
    <article className="report">
      <section className="rp-page cover">
        <div className="rp-brand">BizLens</div>
        <h1>Business review</h1>
        <h2>{c.name}</h2>
        <div className="rp-meta">{period}{c.industry ? ` · ${c.industry}` : ''}</div>
        <div className="rp-meta">Prepared {dateLabel(new Date().toISOString().slice(0, 10))}{me?.org ? ` · ${me.org}` : ''}</div>
        <div className={`trust ${rc?.status ?? 'unverifiable'}`}>
          <div className="t">{rc?.status === 'verified' ? '✓ Figures match TallyPrime' : rc?.status === 'differences' ? '⚠ Some balances differ from TallyPrime' : 'Not verifiable against TallyPrime'}</div>
          <div className="d">{rc ? `${rc.matched} of ${rc.checked} ledger balances rebuilt from vouchers match the closing balances Tally reports.` : ''} Books {dateLabel(a.from)} to {dateLabel(a.to)}{c.last_sync_at ? `, last verified read ${dateLabel(c.last_sync_at.slice(0, 10))}` : ''}. Every figure can be traced to its vouchers in BizLens.</div>
        </div>
      </section>

      <section className="rp-page">
        <h2>Your business at a glance</h2>
        <p className="lead">{g.profitPerMonth >= 0 ? `The business makes about ${inr(g.profitPerMonth)} a month after all costs and tax, on sales of ${inr(g.salesPerMonth)}.` : `Costs are running about ${inr(-g.profitPerMonth)} a month above sales of ${inr(g.salesPerMonth)}.`} {h.outlook?.summary}</p>
        <div className="kpis">
          <K l="Sales a month" v={inr(g.salesPerMonth)} /><K l="Profit a month" v={inr(g.profitPerMonth)} s={`${pct(o.profitMargin, 0)} of sales`} tone={g.profitPerMonth < 0 ? 'bad' : ''} />
          <K l="Cash and bank" v={inr(g.cash)} s={a.runway.months != null ? `${a.runway.months.toFixed(1)} months if sales stopped` : undefined} /><K l="Owed to you" v={inr(cu.totalOutstanding)} s={`${inr(cu.totalOverdue)} past due`} />
        </div>
        <h3>Where every ₹100 of sales goes</h3>
        <table className="rp-t"><tbody>
          <tr><td>Variable costs</td><td className="r">₹{o.per100.variable.toFixed(0)}</td></tr><tr><td>Fixed costs</td><td className="r">₹{o.per100.fixed.toFixed(0)}</td></tr>
          {o.per100.tax > 0.5 && <tr><td>Tax</td><td className="r">₹{o.per100.tax.toFixed(0)}</td></tr>}<tr><td><b>Left as profit</b></td><td className="r"><b>₹{o.per100.profit.toFixed(0)}</b></td></tr>
        </tbody></table>
        {h.changed?.length > 0 && <><h3>What changed</h3><ul>{h.changed.map((x: any, i: number) => <li key={i}>{x.text}</li>)}</ul></>}
        {concerns.length > 0 && <><h3>What needs attention</h3>{concerns.map((f: any, i: number) => <div key={i} className={`rp-f ${f.severity ?? 'warning'}`}><div className="h"><b>{f.title}</b></div><div>{f.detail}</div>{f.action && <div className="do"><b>Do this:</b> {f.action}</div>}</div>)}</>}
      </section>

      <section className="rp-page">
        <h2>Sales, costs and profit</h2>
        <Chart svg width={CW} height={250} option={waterfall(steps)} />
        <div className="kpis">
          <K l="Contribution margin" v={pct(o.contributionMargin, 0)} s="of each sale after variable costs" /><K l="Fixed costs a month" v={inr(pm(o.fixed))} />
          <K l="Sales needed to cover costs" v={o.breakEven.salesPerMonth ? inr(o.breakEven.salesPerMonth) : 'n/a'} s="a month" /><K l="Room before losses" v={o.breakEven.marginOfSafety != null ? `${Math.round(o.breakEven.marginOfSafety * 100)}%` : 'n/a'} s="sales could fall" />
        </div>
        {om.months.length > 1 && <><h3>Month by month</h3>
          <Chart svg width={CW} height={220} option={{ animation: false, legend: { top: 0, right: 0 }, xAxis: { type: 'category', data: om.months.map(monthLabel) }, series: [{ name: 'Sales', type: 'bar', data: om.sales, itemStyle: { color: '#c7d3e0' } }, { name: 'Profit', type: 'line', data: om.profit, itemStyle: { color: COLORS.brand }, lineStyle: { color: COLORS.brand } }] }} />
          {om.complete.some((x: boolean) => !x) && <p className="muted small">The latest month is still in progress and is not compared with whole months.</p>}</>}
        <h3>Biggest costs</h3>
        <table className="rp-t"><thead><tr><th>Cost</th><th>Behaves as</th><th className="r">A month</th><th className="r">% of sales</th></tr></thead><tbody>
          {o.lines.slice(0, 8).map((l: any) => <tr key={l.ledger}><td>{l.ledger}</td><td>{l.bucket === 'variable' ? 'Variable' : 'Fixed'}{l.source === 'auto' && l.confidence < 0.8 ? ' (guess)' : ''}</td><td className="r">{inr(pm(l.amount))}</td><td className="r">{o.sales > 0 ? `${((l.amount / o.sales) * 100).toFixed(1)}%` : 'n/a'}</td></tr>)}
        </tbody></table>
        {o.breakEven.unconfirmedShare > 0.05 && <p className="muted small">{Math.round(o.breakEven.unconfirmedShare * 100)}% of costs are still BizLens guesses between fixed and variable; the sales-needed figure depends on them.</p>}
      </section>

      <section className="rp-page">
        <h2>Customers</h2>
        <div className="kpis"><K l="Owed to you" v={inr(cu.totalOutstanding)} s={cu.reconciliation.matched ? 'matches receivable ledgers' : `differs from ledgers by ${inr(Math.abs(cu.reconciliation.difference))}`} /><K l="Past due" v={inr(cu.totalOverdue)} /><K l="Biggest customer" v={pct(cu.concentration.top1, 0)} s="of sales" /><K l={cu.concentration.count >= 5 ? 'Top 5 customers' : `All ${cu.concentration.count} customers`} v={pct(cu.concentration.count >= 5 ? cu.concentration.top5 : 1, 0)} s="of sales" /></div>
        <h3>Largest customers</h3>
        <table className="rp-t"><thead><tr><th>Customer</th><th className="r">Sales</th><th className="r">Pays in</th><th className="r">Owes</th><th className="r">Worth after waiting</th></tr></thead><tbody>
          {[...cu.rows].sort((x: any, y: any) => y.sales - x.sales).slice(0, 10).map((x: any) => <tr key={x.name}><td>{x.name}</td><td className="r">{inr(x.sales)}</td><td className="r">{x.avgDaysToPay != null ? `${Math.round(x.avgDaysToPay)} d${x.method === 'fifo' ? ' (est.)' : ''}` : 'n/a'}</td><td className="r">{inr(x.outstanding)}</td><td className="r">{inr(x.netContribution)}</td></tr>)}
        </tbody></table>
        <p className="muted small">Payment days use Tally bill references where available; otherwise receipts are matched oldest bill first and marked estimated.</p>
        {cu.findings.slice(0, 3).map((f: any) => <Finding key={f.id} f={f} />)}
        {(pr.available || st.available) && <><h2 style={{ marginTop: 22 }}>Products and stock</h2>
          {st.available && <div className="kpis"><K l="Stock held" v={inr(st.totalValue)} /><K l="Beyond 90 days of sales" v={inr(st.excessValue)} s="could be released as cash" /><K l="No sale in 6 months" v={inr(st.notMovingValue)} /></div>}
          {pr.available && <table className="rp-t"><thead><tr><th>Product</th><th className="r">Sales</th><th className="r">Share</th><th className="r">Margin</th></tr></thead><tbody>{pr.rows.slice(0, 8).map((r: any) => <tr key={r.item}><td>{r.item}</td><td className="r">{inr(r.revenue)}</td><td className="r">{pct(r.share, 0)}</td><td className="r">{r.marginPct != null ? pct(r.marginPct, 0) : 'no cost'}</td></tr>)}</tbody></table>}
          {st.available && <p className="muted small">{st.note}</p>}</>}
      </section>

      <section className="rp-page">
        <h2>Cash and the months ahead</h2>
        <p className="lead">{a.bridge.headline}</p>
        <table className="rp-t"><tbody>{a.bridge.steps.map((s: any, i: number) => <tr key={i}><td>{s.label}</td><td className="r">{inr(s.amount)}</td></tr>)}</tbody></table>
        <h3>Cash over the next 13 weeks <span className="muted small">(forecast)</span></h3>
        <Chart svg width={CW} height={220} option={{ animation: false, legend: { top: 0, right: 0 }, xAxis: { type: 'category', data: c13.weeks.map((w: any) => `W${w.week}`) }, series: [{ name: 'Expected', type: 'line', data: c13.weeks.map((w: any) => w.closing), itemStyle: { color: COLORS.var }, lineStyle: { type: 'dashed', color: COLORS.var } }, ...(c13.conservative ? [{ name: 'If things go worse', type: 'line', data: c13.conservative.weeks.map((w: any) => w.closing), symbol: 'none', lineStyle: { type: 'dotted', color: COLORS.fix } }] : [])] }} />
        {c13.firstShortfallWeek != null ? <p className="warn">On the expected path cash runs short in week {c13.firstShortfallWeek}. Lowest point {inr(c13.minCash)}.</p> : <p>No cash shortfall expected in the next 13 weeks. Lowest point {inr(c13.minCash)}{c13.conservative?.firstShortfallWeek ? `; in the worse case cash runs short in week ${c13.conservative.firstShortfallWeek}` : ''}.</p>}
        <div className="kpis"><K l="If sales stopped" v={a.runway.months != null ? `${a.runway.months.toFixed(1)} months` : 'n/a'} /><K l="Loan payment cover" v={a.loan.value != null ? `${a.loan.value.toFixed(1)}×` : 'No loan'} /><K l="Next 12 months sales" v={inr(a.forecast.annualSales)} s="forecast" /><K l="Next 12 months profit" v={inr(a.forecast.annualProfit)} s="forecast" /></div>
      </section>

      <section className="rp-page">
        <h2>Goals and decisions</h2>
        {goals.length ? <table className="rp-t"><thead><tr><th>Goal</th><th className="r">Now</th><th className="r">Target</th><th>Status</th></tr></thead><tbody>{goals.map((x) => { const t = gl.data.types.find((y: any) => y.type === x.type); const f = (v: number | null) => v == null ? 'n/a' : t?.unit === 'percent' ? `${v.toFixed(1)}%` : inr(v); return <tr key={x.id}><td>{t?.label}</td><td className="r">{f(x.current)}</td><td className="r">{f(x.target)}</td><td>{x.status === 'reached' ? 'Reached' : x.status === 'on-track' ? 'On track' : x.status === 'behind' ? 'Behind' : 'In progress'}</td></tr>; })}</tbody></table> : <p className="muted">No goals have been set yet.</p>}
        <h2 style={{ marginTop: 22 }}>Data quality</h2>
        <ul>
          <li>{rc?.status === 'verified' ? 'All ledger balances rebuilt from vouchers match Tally.' : `${rc?.mismatches?.length ?? 0} ledger balance(s) differ from Tally; see Data & Trust.`}</li>
          <li>Tally profit {inr(o.reconciliation.statementNetProfit)}, BizLens profit {inr(o.reconciliation.ownerProfit)}{Math.abs(o.reconciliation.ignored) > 1 ? ` (${inr(o.reconciliation.ignored)} of costs left out by you)` : ''}.</li>
          {o.stockEstimated && <li>Monthly stock movement is estimated; period totals use Tally’s actual stock.</li>}
          {!cu.reconciliation.matched && <li>Customer dues differ from the receivable ledgers by {inr(Math.abs(cu.reconciliation.difference))}.</li>}
          {(h.caveats ?? []).map((x: string, i: number) => <li key={i}>{x}</li>)}
        </ul>
        <p className="foot">Generated by BizLens from data read from TallyPrime. Forecasts are not recorded figures. This review is management information, not audited advice.</p>
      </section>
    </article>
  </div>;
}

function K({ l, v, s, tone = '' }: { l: string; v: ReactNode; s?: ReactNode; tone?: string }) {
  return <div className={`k ${tone}`}><div className="l">{l}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>;
}
function Finding({ f }: { f: any }) {
  return <div className={`rp-f ${f.severity}`}><div className="h"><b>{f.title}</b> <span className="tag">{SEV[f.severity] ?? f.severity}</span></div><div>{f.detail}</div>{f.action && <div className="do"><b>Do this:</b> {f.action}</div>}</div>;
}
