import { useEffect, type ReactNode } from 'react';
import { api } from '../api';
import { Chart, COLORS } from '../chart';
import { Spinner, Notice, useLoad } from '../ui';
import { dateLabel, days, inr, monthLabel, num, pct } from '../fmt';

/**
 * Print-ready report. Renders outside the app shell on an A4 sheet so the screen preview
 * matches the printout; "Download PDF" uses the browser's print-to-PDF (vector text, SVG charts).
 */
const MAXES: Record<string, number> = { liquidity: 250, discipline: 200, structure: 200, concentration: 150, networth: 200 };
const NAMES: Record<string, string> = { liquidity: 'Liquidity', discipline: 'Discipline', structure: 'Structure', concentration: 'Concentration', networth: 'Net worth' };
const SEV: Record<string, string> = { critical: 'Act now', warning: 'Watch', info: 'Note', positive: 'Strength' };
const CW = 680; // chart width that fits an A4 text column

export function Report({ id, query, me }: { id: number; query: URLSearchParams; me: any }) {
  const qs = new URLSearchParams(); if (query.get('from')) qs.set('from', query.get('from')!); if (query.get('to')) qs.set('to', query.get('to')!);
  const co = useLoad<any>(() => api(`/api/companies/${id}`), [id]);
  const an = useLoad<any>(() => api(`/api/companies/${id}/analysis?${qs}`), [id, qs.toString()]);
  const ac = useLoad<any[]>(() => api(`/api/companies/${id}/actions`), [id]);
  const ready = !!(co.data && an.data && !an.data.empty && ac.data);

  useEffect(() => {
    if (!ready) return;
    const prev = document.title;
    document.title = `BizLens – ${co.data.name}${an.data.from ? ` – ${an.data.from} to ${an.data.to}` : ''}`.replace(/[\\/:*?"<>|]/g, '-');
    return () => { document.title = prev; };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = async () => { await document.fonts?.ready; window.print(); };
  const back = `#/c/${id}/overview`;

  if (co.loading || an.loading || ac.loading) return <Spinner />;
  const err = co.error || an.error || ac.error;
  if (err) return <div style={{ padding: 30 }}><Notice tone="bad">{err}</Notice></div>;
  if (!ready) return <div style={{ padding: 30 }}><Notice tone="warn">There is no data to report on yet.</Notice><p><a href={back}>← Back</a></p></div>;

  const c = co.data, a = an.data, tally = a.mode === 'tally';
  if (!a.report) return <div style={{ padding: 30 }}><Notice tone="warn">{a.note ?? 'Enter a period first.'}</Notice><p><a href={back}>← Back</a></p></div>;
  const r = a.report, m = r.monthly, findings: any[] = a.findings ?? [];
  const risks = findings.filter((f) => f.severity !== 'positive'), strengths = findings.filter((f) => f.severity === 'positive');
  const open = (ac.data ?? []).filter((x) => x.status === 'open');
  const done = (ac.data ?? []).filter((x) => x.status === 'done');
  const rc = a.reconcile;
  const period = tally ? `${dateLabel(a.from)} – ${dateLabel(a.to)}` : (a.periodLabel ?? 'Latest period');

  return <div className="report-wrap">
    <div className="report-bar no-print">
      <a className="btn" href={back}>← Back to dashboard</a><span className="grow" />
      <span className="sub">Choose “Save as PDF” in the print dialog. Turn on “Background graphics” for full colour.</span>
      <button className="btn primary" onClick={download}>Download PDF</button>
    </div>

    <article className="report">
      {/* ── cover ── */}
      <section className="rp-page cover">
        <div className="rp-brand">BizLens</div>
        <h1>Business review</h1>
        <h2>{c.name}</h2>
        <div className="rp-meta">{period}{c.industry ? ` · ${c.industry}` : ''}</div>
        <div className="rp-meta">Prepared by {me.org ?? 'your advisor'} · {dateLabel(new Date().toISOString().slice(0, 10))}</div>
        <div className={`trust ${tally ? (rc?.status ?? 'unverifiable') : 'manual'}`}>
          {tally ? <>
            <div className="t">{rc?.status === 'verified' ? '✓ Figures match TallyPrime' : rc?.status === 'differences' ? '⚠ Some balances differ from TallyPrime' : 'Not verifiable against TallyPrime'}</div>
            <div className="d">{rc ? `${rc.matched} of ${rc.checked} ledger balances rebuilt from vouchers match the closing balances reported by Tally.` : ''}
              {' '}Books {dateLabel(a.from)} to {dateLabel(a.to)}{c.last_sync_at ? ` · last synced ${dateLabel(c.last_sync_at.slice(0, 10))}` : ''}. Every figure can be traced to its vouchers in the BizLens app.</div>
          </> : <>
            <div className="t">Based on figures entered by the business</div>
            <div className="d">These figures were typed in by the user and have not been checked against accounting software.</div>
          </>}
        </div>
      </section>

      {/* ── summary ── */}
      <section className="rp-page">
        <h2>Executive summary</h2>
        <div className="rp-row">
          <div className="score"><div className="n">{Math.round(a.score.total)}</div><div className="of">of {a.score.max}</div><div className="band">{a.score.band}</div></div>
          <div className="grow">{Object.entries(a.score.scores).map(([k, v]) => <div key={k} className="barrow"><span>{NAMES[k]}</span><div className="bar"><i style={{ width: `${((v as number) / MAXES[k]) * 100}%`, background: (v as number) / MAXES[k] > 0.7 ? COLORS.green : (v as number) / MAXES[k] > 0.45 ? COLORS.amber : COLORS.red }} /></div><b>{v as number}/{MAXES[k]}</b></div>)}</div>
        </div>
        {tally && a.bridge?.headline && <p className="lead">{a.bridge.headline}</p>}
        <h3>Top priorities</h3>
        {risks.slice(0, 3).map((f) => <Finding key={f.id} f={f} />)}
        {!risks.length && <p>Nothing needs urgent attention.</p>}
        {strengths.length > 0 && <><h3>What is working</h3><ul>{strengths.slice(0, 4).map((f) => <li key={f.id}><b>{f.title}</b> — {f.detail}</li>)}</ul></>}
      </section>

      {/* ── operating performance ── */}
      <section className="rp-page">
        <h2>Operating performance</h2>
        <div className="kpis">
          <K l="Sales / month" v={inr(m.Rm)} /><K l="Contribution margin" v={pct(m.cmPct)} s={`${inr(m.contribution)} / month`} />
          <K l="Operating profit / month" v={inr(m.opProfit)} s={`${pct(m.opPct)} of sales`} tone={m.opProfit < 0 ? 'bad' : ''} /><K l="Break-even sales / month" v={inr(m.beSales)} s={`Margin of safety ${pct(m.mosPct, 0)}`} />
          <K l="Cash & bank" v={inr(r.bs.cash)} s={r.health.cashRunway != null ? `${num(r.health.cashRunway)} months of fixed costs` : undefined} /><K l="Days to collect" v={days(a.wc?.dso)} s={`Stock ${days(a.wc?.dio)} · Pay ${days(a.wc?.dpo)}`} />
          <K l="Cash locked in operations" v={inr(a.wc?.cashLocked)} s={`≈ ${inr(a.wc?.financingCostPerMonth)} / month to finance`} /><K l="Profit days in a year" v={a.breakEven ? String(Math.round(a.breakEven.profitDays)) : '—'} s={a.breakEven ? `Break-even by day ${Math.round(a.breakEven.beDays)}` : undefined} />
        </div>
        {tally && a.monthly?.months?.length > 1 && <><h3>Sales and profit by month</h3>
          <Chart svg width={CW} height={230} option={{ animation: false, legend: { top: 0, right: 0 }, xAxis: { type: 'category', data: a.monthly.months.map(monthLabel) }, series: [{ name: 'Sales', type: 'bar', data: a.monthly.sales, itemStyle: { color: COLORS.teal2 } }, { name: 'Profit', type: 'line', data: a.monthly.result, itemStyle: { color: COLORS.navy } }] }} /></>}
        {!tally && (a.history?.length ?? 0) > 1 && <><h3>Trend, period by period</h3>
          <Chart svg width={CW} height={230} option={{ animation: false, legend: { top: 0, right: 0 }, xAxis: { type: 'category', data: a.history.map((x: any) => x.label) }, series: [{ name: 'Sales / month', type: 'bar', data: a.history.map((x: any) => x.salesMonthly), itemStyle: { color: COLORS.teal2 } }, { name: 'Profit / month', type: 'line', data: a.history.map((x: any) => x.profitMonthly), itemStyle: { color: COLORS.navy } }] }} /></>}
        {a.ratings && <><h3>Health at a glance</h3><table className="rp-t"><tbody>{Object.entries({ cashRunway: 'Cash runway', deRatio: 'Debt vs equity', icr: 'Interest cover', profit: 'Operating profit', mos: 'Margin of safety' }).map(([k, l]) => a.ratings[k] && <tr key={k}><td>{l}</td><td className="r"><b>{a.ratings[k].label}</b></td></tr>)}</tbody></table></>}
      </section>

      {/* ── cash ── */}
      {tally && <section className="rp-page">
        <h2>Where the profit went</h2>
        <p className="lead">{a.bridge.headline}</p>
        <table className="rp-t"><tbody>{a.bridge.steps.map((s: any, i: number) => <tr key={i}><td>{s.label}</td><td className="r">{inr(s.amount)}</td></tr>)}</tbody></table>
        <h3>Cash — next 13 weeks</h3>
        <Chart svg width={CW} height={220} option={{ animation: false, xAxis: { type: 'category', data: a.cash13.weeks.map((w: any) => `W${w.week}`) }, series: [{ name: 'Closing cash', type: 'line', data: a.cash13.weeks.map((w: any) => w.closing), areaStyle: { color: 'rgba(14,107,99,.12)' }, itemStyle: { color: COLORS.teal }, markLine: { silent: true, symbol: 'none', data: [{ yAxis: 0 }], lineStyle: { color: COLORS.red } } }] }} />
        {a.cash13.firstShortfallWeek != null ? <p className="warn">Cash runs short in week {a.cash13.firstShortfallWeek} unless something changes. Lowest point: {inr(a.cash13.minCash)}.</p> : <p>No cash shortfall expected in the next 13 weeks. Lowest point: {inr(a.cash13.minCash)}.</p>}
        {a.cash13.topCollectionRisks?.length > 0 && <><h3>Collections most at risk</h3><table className="rp-t"><thead><tr><th>Customer</th><th className="r">Amount</th><th className="r">Likely to be paid</th></tr></thead><tbody>{a.cash13.topCollectionRisks.slice(0, 5).map((x: any) => <tr key={x.customer}><td>{x.customer}</td><td className="r">{inr(x.amount)}</td><td className="r">{dateLabel(x.expected)}</td></tr>)}</tbody></table></>}
      </section>}

      {/* ── customers ── */}
      {tally && a.customers?.rows?.length > 0 && <section className="rp-page">
        <h2>Customers</h2>
        <div className="kpis"><K l="Owed to you" v={inr(a.customers.totalOutstanding)} /><K l="Overdue" v={inr(a.customers.totalOverdue)} tone={a.customers.totalOverdue > 0 ? 'warn' : ''} /><K l="Biggest customer" v={pct(a.customers.concentration.top1, 0)} s="of sales" /><K l="Top 3 customers" v={pct(a.customers.concentration.top3, 0)} s="of sales" /></div>
        <h3>Top 10 by sales</h3>
        <table className="rp-t"><thead><tr><th>Customer</th><th className="r">Sales</th><th className="r">Pays in</th><th className="r">Owes</th><th className="r">Overdue</th><th>Risk</th></tr></thead><tbody>
          {[...a.customers.rows].sort((x: any, y: any) => y.sales - x.sales).slice(0, 10).map((x: any) => <tr key={x.name}><td>{x.name}</td><td className="r">{inr(x.sales)}</td><td className="r">{days(x.avgDaysToPay)} <span className="muted">(terms {days(x.creditPeriod)})</span></td><td className="r">{inr(x.outstanding)}</td><td className="r">{inr(x.overdue)}</td><td>{x.risk}</td></tr>)}
        </tbody></table>
        <p className="muted small">Showing the 10 largest of {a.customers.rows.length} customers. The full list is in the app.</p>
        {a.customers.findings?.length > 0 && <><h3>Observations</h3>{a.customers.findings.slice(0, 4).map((f: any) => <Finding key={f.id} f={f} />)}</>}
      </section>}

      {/* ── leakage + bank ── */}
      {tally && (a.leakage?.length > 0 || a.bank) && <section className="rp-page">
        {a.leakage?.length > 0 && <><h2>Money leaking out</h2>{a.leakage.slice(0, 6).map((f: any) => <Finding key={f.id} f={f} />)}{a.leakage.length > 6 && <p className="muted small">{a.leakage.length - 6} more in the app.</p>}</>}
        {a.bank && <><h2 style={{ marginTop: 22 }}>Bank readiness</h2>
          <div className="kpis"><K l="Drawing power" v={inr(a.bank.drawingPower.total)} /><K l="Limit used" v={inr(a.bank.drawingPower.utilised)} s={a.bank.drawingPower.utilisationPct != null ? `${Math.round(a.bank.drawingPower.utilisationPct)}% of drawing power` : undefined} /><K l="Headroom" v={a.bank.drawingPower.headroom != null ? inr(a.bank.drawingPower.headroom) : '—'} /><K l="DSCR" v={a.bank.dscr.value != null ? num(a.bank.dscr.value, 2) : '—'} s="Banks usually want 1.25+" /></div>
          {a.bank.findings?.slice(0, 3).map((f: any) => <Finding key={f.id} f={f} />)}</>}
      </section>}

      {/* ── recommendations + actions ── */}
      <section className="rp-page">
        <h2>Recommendations</h2>
        {risks.slice(0, 8).map((f, i) => <div key={f.id} className="rec"><div className="no">{i + 1}</div><div><b>{f.action ?? f.title}</b><div className="muted small">{f.title}{f.impact > 0 ? ` · ≈ ${inr(f.impact)} a year` : ''}</div></div></div>)}
        {!risks.length && <p>No recommendations right now.</p>}
        <h3>Action tracker</h3>
        {open.length === 0 && done.length === 0 ? <p className="muted">No actions are being tracked yet.</p> : <table className="rp-t"><thead><tr><th>Action</th><th>Status</th><th>Result</th></tr></thead><tbody>
          {[...open, ...done].slice(0, 12).map((x) => <tr key={x.id}><td>{x.title}{x.owner ? <span className="muted"> · {x.owner}</span> : null}</td><td>{x.status === 'open' ? 'Open' : 'Done'}</td><td>{x.verdict === 'improved' ? 'Improved' : x.verdict === 'worsened' ? 'Worse' : x.verdict === 'unchanged' ? 'No change' : '—'}</td></tr>)}
        </tbody></table>}
        <p className="foot">Generated by BizLens from {tally ? 'data read from TallyPrime' : 'figures entered by the business'}. This review is for management information and is not audited advice.</p>
      </section>
    </article>
  </div>;
}

function K({ l, v, s, tone = '' }: { l: string; v: ReactNode; s?: ReactNode; tone?: string }) {
  return <div className={`k ${tone}`}><div className="l">{l}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>;
}
function Finding({ f }: { f: any }) {
  return <div className={`rp-f ${f.severity}`}>
    <div className="h"><b>{f.title}</b> <span className="tag">{SEV[f.severity] ?? f.severity}</span>{f.impact > 0 && <span className="imp">≈ {inr(f.impact)} / yr</span>}</div>
    <div>{f.detail}</div>{f.action && <div className="do"><b>Do this:</b> {f.action}</div>}
  </div>;
}
