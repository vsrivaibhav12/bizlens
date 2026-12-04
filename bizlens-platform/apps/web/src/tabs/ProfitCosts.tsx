import { useState } from 'react';
import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Pie } from '../chart';
import { inr } from '../fmt';
import { Est, Fig, Panel, QuestionPage, Skeleton, Strip, Tag } from '../kit';
import { Notice, useTrace } from '../ui';

const tagLabel: Record<string, string> = { interest: 'Loan interest', noncash: 'No cash payment', tax: 'Tax', oneoff: 'One-off', ignore: 'Left out' };

export function ProfitCosts({ c, a, story, reload }: TabProps) {
  const s = story?.costs, trace = useTrace();
  if (!s) return <Skeleton h={320} />;
  const o = a.owner, be = o.breakEven, pm = (v: number) => v / o.months;
  return <QuestionPage s={s}
    figures={<Strip cols={2} className="lead-first">
      <Fig label="Sales needed to cover costs" value={be.salesPerMonth ? inr(be.salesPerMonth) : 'n/a'} sub="a month" tone={be.marginOfSafety != null && be.marginOfSafety < 0 ? 'bad' : ''} />
      <Fig label="Sales" value={inr(pm(o.sales))} sub="a month" onClick={() => trace.figure('revenue', 'Sales')} />
      <Fig label="Fixed costs" value={inr(pm(o.fixed))} sub="a month" />
    </Strip>}
    chart={s.pie && <Pie title={s.pie.title} slices={s.pie.slices} />}>
    <Panel flush title="Biggest costs">
      <div className="scroll"><table className="dt"><thead><tr><th>Cost</th><th>Behaves as</th><th className="r">A month</th><th className="r">% of sales</th></tr></thead><tbody>
        {o.lines.slice(0, 15).map((l: any) => <tr key={l.ledger} onClick={() => trace.ledger(l.ledger)}>
          <td className="nm">{l.ledger}<span className="sm">{l.tags.map((t: string) => tagLabel[t]).filter(Boolean).join(', ') || (l.source === 'manual' ? 'Confirmed by you' : '')}</span></td>
          <td>{l.bucket === 'variable' ? <Tag tone="var">{l.variable < l.amount - 1 ? 'Partly variable' : 'Variable'}</Tag> : <Tag tone="fix">Fixed</Tag>}{l.source === 'auto' && l.confidence < 0.8 && <> <Est title="BizLens guessed this from how the cost moves with sales">Guess</Est></>}</td>
          <td className="r">{inr(pm(l.amount))}</td><td className="r">{o.sales > 0 ? `${((l.amount / o.sales) * 100).toFixed(1)}%` : 'n/a'}</td>
        </tr>)}
      </tbody><tfoot><tr><td colSpan={2}>Total costs{o.stockAdjustment ? ', including stock movement' : ''}</td><td className="r">{inr(pm(o.totalCosts))}</td><td className="r">{o.sales > 0 ? `${((o.totalCosts / o.sales) * 100).toFixed(1)}%` : 'n/a'}</td></tr></tfoot></table></div>
    </Panel>
    <CostReview c={c} a={a} reload={reload} />
  </QuestionPage>;
}

/* ───────────── the owner-language cost review ───────────── */
type Ans = 'yes' | 'no' | 'partly';
function CostReview({ c, a, reload }: { c: any; a: any; reload: () => void; editable?: boolean }) {
  const [all, setAll] = useState(false), [busy, setBusy] = useState(''), [skipped, setSkipped] = useState<string[]>([]), [err, setErr] = useState('');
  const [share, setShare] = useState<Record<string, number>>({});
  const rows: any[] = a.classification;
  const sens: Record<string, number> = Object.fromEntries((a.owner.breakEven.sensitivity ?? []).map((s: any) => [s.ledger, Math.abs(s.delta ?? 0)]));
  const todo = rows.filter((r) => r.source === 'auto' && r.confidence < 0.8 && !skipped.includes(r.ledger)).sort((x, y) => (sens[y.ledger] ?? 0) - (sens[x.ledger] ?? 0) || Math.abs(y.total) - Math.abs(x.total));
  const list = all ? rows : todo;
  const save = async (ledger: string, body: any) => {
    setBusy(ledger); setErr('');
    try { await api(`/api/companies/${c.id}/classification`, { method: 'PUT', body: { items: [{ ledger, ...body }] } }); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };
  const answer = (r: any, ans: Ans) => save(r.ledger, { bucket: ans === 'no' ? 'fixed' : 'variable', varShare: ans === 'yes' ? 1 : ans === 'no' ? 0 : (share[r.ledger] ?? Math.round((r.varShare || 0.5) * 100)) / 100, tags: r.tags });
  const toggle = (r: any, t: string) => { const tags = r.tags.includes(t) ? r.tags.filter((x: string) => x !== t) : [...r.tags, t]; return save(r.ledger, { bucket: r.bucket, varShare: r.varShare, tags }); };
  const cur = (r: any): Ans => (r.bucket === 'fixed' ? 'no' : r.varShare >= 0.999 ? 'yes' : 'partly');
  return <Panel title="Check how your costs behave" sub={todo.length ? `${todo.length} cost${todo.length > 1 ? 's' : ''} where BizLens is guessing. Your answer changes sales-needed-to-cover-costs and every projection.` : 'Every cost is confirmed or clearly behaves one way.'}
    right={<button className="btn small" onClick={() => setAll(!all)}>{all ? 'Show only guesses' : 'Show all costs'}</button>}>
    {err && <Notice tone="bad">{err}</Notice>}
    {list.length === 0 && <p className="muted" style={{ margin: 0 }}>Nothing to confirm. Use “Show all costs” to review any cost.</p>}
    <div className="review">{list.slice(0, all ? 60 : 8).map((r) => <div key={r.ledger} className="rv">
      <div className="rv-h"><b>{r.ledger}</b><span className="muted">{inr(r.total / a.owner.months)} a month</span>{r.source === 'manual' && <Tag tone="good">Confirmed</Tag>}{r.source === 'manual' && <button className="link small" onClick={() => save(r.ledger, { reset: true })}>Undo</button>}</div>
      <p className="rv-q">Does this cost usually rise when your sales rise?</p>
      <div className="pill-grp" role="group" aria-label={`Behaviour of ${r.ledger}`}>
        <button className={r.source === 'manual' && cur(r) === 'yes' ? 'on' : ''} disabled={busy === r.ledger} onClick={() => answer(r, 'yes')}>Yes, it moves with sales</button>
        <button className={r.source === 'manual' && cur(r) === 'no' ? 'on' : ''} disabled={busy === r.ledger} onClick={() => answer(r, 'no')}>No, it stays broadly fixed</button>
        <button className={r.source === 'manual' && cur(r) === 'partly' ? 'on' : ''} disabled={busy === r.ledger} onClick={() => answer(r, 'partly')}>Partly, split it</button>
        <button onClick={() => setSkipped([...skipped, r.ledger])}>Not sure</button>
      </div>
      {(cur(r) === 'partly' || r.cls === 'semi') && <label className="small muted" style={{ display: 'block', marginTop: 8 }}>About <input type="number" min={0} max={100} style={{ width: 64 }} defaultValue={Math.round((r.varShare || 0.5) * 100)} onChange={(e) => setShare({ ...share, [r.ledger]: Math.max(0, Math.min(100, Number(e.target.value))) })} onBlur={() => r.source === 'manual' && answer(r, 'partly')} />% of it moves with sales</label>}
      <div className="rv-tags">{[['interest', 'It is a loan or finance charge'], ['noncash', 'It needs no cash payment'], ['oneoff', 'It is one-off or unusual'], ['tax', 'It is tax'], ['ignore', 'Leave it out of the analysis']].map(([t, l]) => <label key={t}><input type="checkbox" checked={r.tags.includes(t)} disabled={busy === r.ledger} onChange={() => toggle(r, t)} />{l}</label>)}</div>
      <p className="small muted" style={{ margin: '6px 0 0' }}>{r.source === 'auto' ? `BizLens’s guess: ${r.reason}` : 'You confirmed this.'}</p>
    </div>)}</div>
  </Panel>;
}
