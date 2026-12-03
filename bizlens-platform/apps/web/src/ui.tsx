import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ChevronRight, TrendingDown, TrendingUp } from 'lucide-react';
import { api } from './api';
import { dateLabel, inr, inrFull, isNum } from './fmt';

export function Card({ title, right, children, className = '' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{(title || right) && <header><h3>{title}</h3>{right}</header>}{children}</section>;
}
export function Stat({ label, value, sub, tone = '' }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return <div className={`stat ${tone}`}><div className="l">{label}</div><div className="v">{value}</div>{sub && <div className="s">{sub}</div>}</div>;
}
export const Badge = ({ tone = '', children }: { tone?: string; children: ReactNode }) => <span className={`badge ${tone}`}>{children}</span>;
export const Notice = ({ tone = '', children }: { tone?: string; children: ReactNode }) => <div className={`notice ${tone}`}>{children}</div>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export const Spinner = () => <div className="spin" aria-label="Loading" />;
export const Money = ({ v, full }: { v: number | null | undefined; full?: boolean }) => <span className={`num ${isNum(v) && v < 0 ? 'neg' : ''}`} title={inrFull(v)}>{full ? inrFull(v) : inr(v)}</span>;

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [s, set] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    set((p) => ({ ...p, loading: true, error: null }));
    fn().then((data) => live && set({ data, error: null, loading: false }), (e) => live && set({ data: null, error: String(e.message ?? e), loading: false }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...s, reload: () => setN((x) => x + 1) };
}

export function Drawer({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return <><div className="scrim" onClick={onClose} /><aside className="drawer" role="dialog" aria-modal="true"><header><h3>{title}</h3><button className="btn small" onClick={onClose}>Close</button></header><div className="body">{children}</div></aside></>;
}

/* ── trace: any figure can be opened down to its ledgers and vouchers ── */
interface TraceApi { item: (name: string) => void; ledger: (name: string) => void; figure: (key: string, label?: string) => void; voucher: (id: string) => void }
const TraceCtx = createContext<TraceApi>({ item() {}, ledger() {}, figure() {}, voucher() {} });
export const useTrace = () => useContext(TraceCtx);

type TraceState = { kind: 'ledger'; name: string } | { kind: 'item'; name: string } | { kind: 'figure'; key: string; label?: string } | { kind: 'voucher'; id: string } | null;

export function TraceProvider({ companyId, range, children }: { companyId: number; range: { from?: string; to?: string }; children: ReactNode }) {
  const [stack, setStack] = useState<NonNullable<TraceState>[]>([]);
  const top = stack[stack.length - 1] ?? null;
  const push = (t: NonNullable<TraceState>) => setStack((s) => [...s, t]);
  const value: TraceApi = { item: (name) => push({ kind: 'item', name }), ledger: (name) => push({ kind: 'ledger', name }), figure: (key, label) => push({ kind: 'figure', key, label }), voucher: (id) => push({ kind: 'voucher', id }) };
  return <TraceCtx.Provider value={value}>{children}
    {top && <Drawer title={top.kind === 'ledger' || top.kind === 'item' ? top.name : top.kind === 'figure' ? (top.label ?? top.key) : 'Voucher'} onClose={() => setStack([])}>
      {stack.length > 1 && <button className="btn small" style={{ marginBottom: 10 }} onClick={() => setStack((s) => s.slice(0, -1))}>← Back</button>}
      {top.kind === 'ledger' && <LedgerTrace companyId={companyId} name={top.name} range={range} />}
      {top.kind === 'item' && <ItemTraceView companyId={companyId} name={top.name} range={range} />}
      {top.kind === 'figure' && <FigureTrace companyId={companyId} k={top.key} range={range} />}
      {top.kind === 'voucher' && <VoucherTrace companyId={companyId} id={top.id} />}
    </Drawer>}
  </TraceCtx.Provider>;
}
const qs = (r: { from?: string; to?: string }) => (r.from ? `&from=${r.from}` : '') + (r.to ? `&to=${r.to}` : '');

function LedgerTrace({ companyId, name, range }: { companyId: number; name: string; range: { from?: string; to?: string } }) {
  const [offset, setOffset] = useState(0);
  const t = useTrace();
  const { data, error, loading } = useLoad<any>(() => api(`/api/companies/${companyId}/trace/ledger?name=${encodeURIComponent(name)}&offset=${offset}&limit=50${qs(range)}`), [companyId, name, offset]);
  if (loading) return <Spinner />;
  if (error) return <Notice tone="bad">{error}</Notice>;
  const flip = ['sales', 'direct_inc', 'indirect_inc'].includes(data.kind) ? -1 : 1; // income is stored as a credit; show it as a positive amount
  return <div className="stack">
    <div className="row wrap gap16"><div><div className="sub">Total in period</div><b className="num">{inrFull(flip * data.total)}</b></div><div><div className="sub">Group</div>{data.kind}</div><div><div className="sub">Vouchers</div>{data.count}</div></div>
    <div className="scroll"><table><thead><tr><th>Date</th><th>Type</th><th>No.</th><th>Against</th><th className="r">Amount</th></tr></thead><tbody>
      {data.vouchers.map((v: any) => <tr key={v.id} className="click" onClick={() => t.voucher(v.id)}><td>{dateLabel(v.date)}</td><td>{v.type}</td><td>{v.number}</td><td className="small">{(v.counter ?? []).slice(0, 2).join(', ')}</td><td className="r"><Money v={flip * v.amount} full /></td></tr>)}
    </tbody></table></div>
    <div className="row"><button className="btn small" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous</button><span className="sub grow center">{offset + 1}–{Math.min(data.count, offset + 50)} of {data.count}</span><button className="btn small" disabled={offset + 50 >= data.count} onClick={() => setOffset(offset + 50)}>Next</button></div>
  </div>;
}
function ItemTraceView({ companyId, name, range }: { companyId: number; name: string; range: { from?: string; to?: string } }) {
  const [offset, setOffset] = useState(0);
  const t = useTrace();
  const { data, error, loading } = useLoad<any>(() => api(`/api/companies/${companyId}/trace/item?name=${encodeURIComponent(name)}&offset=${offset}&limit=50${qs(range)}`), [companyId, name, offset]);
  if (loading) return <Spinner />;
  if (error) return <Notice tone="bad">{error}</Notice>;
  return <div className="stack">
    <div className="row wrap gap16"><div><div className="sub">Sold</div><b className="num">{data.sold.qty.toLocaleString('en-IN')} · {inrFull(data.sold.amount)}</b></div><div><div className="sub">Bought</div><b className="num">{data.bought.qty.toLocaleString('en-IN')} · {inrFull(data.bought.amount)}</b></div><div><div className="sub">Vouchers</div>{data.count}</div></div>
    <div className="scroll"><table><thead><tr><th>Date</th><th>Type</th><th>No.</th><th>Party</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Amount</th></tr></thead><tbody>
      {data.vouchers.map((v: any, i: number) => <tr key={v.id + i} className="click" onClick={() => t.voucher(v.id)}><td>{dateLabel(v.date)}</td><td>{v.type}</td><td>{v.number}</td><td className="small">{v.party ?? '—'}</td><td className="r">{v.qty.toLocaleString('en-IN')}</td><td className="r">{inrFull(v.rate)}</td><td className="r">{inrFull(v.amount)}</td></tr>)}
    </tbody></table></div>
    <div className="row"><button className="btn small" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous</button><span className="sub grow center">{data.count ? offset + 1 : 0}–{Math.min(data.count, offset + 50)} of {data.count}</span><button className="btn small" disabled={offset + 50 >= data.count} onClick={() => setOffset(offset + 50)}>Next</button></div>
  </div>;
}
function FigureTrace({ companyId, k, range }: { companyId: number; k: string; range: { from?: string; to?: string } }) {
  const t = useTrace();
  const { data, error, loading } = useLoad<any>(() => api(`/api/companies/${companyId}/trace/figure?key=${encodeURIComponent(k)}${qs(range)}`), [companyId, k]);
  if (loading) return <Spinner />;
  if (error) return <Notice tone="bad">{error}</Notice>;
  return <div className="stack"><div><div className="sub">Total</div><b className="num" style={{ fontSize: 22 }}>{inrFull(data.total)}</b></div>
    <p className="sub">This figure is the sum of these ledgers in your Tally books. Click any ledger to see its vouchers.</p>
    <table><tbody>{data.ledgers.map((l: any) => <tr key={l.ledger} className="click" onClick={() => t.ledger(l.ledger)}><td>{l.ledger}</td><td className="r"><Money v={l.amount} full /></td></tr>)}</tbody></table></div>;
}
function VoucherTrace({ companyId, id }: { companyId: number; id: string }) {
  const { data, error, loading } = useLoad<any>(() => api(`/api/companies/${companyId}/trace/voucher?id=${encodeURIComponent(id)}`), [companyId, id]);
  if (loading) return <Spinner />;
  if (error) return <Notice tone="bad">{error}</Notice>;
  return <div className="stack">
    <div className="row wrap gap16"><div><div className="sub">Date</div>{dateLabel(data.date)}</div><div><div className="sub">Type</div>{data.type}</div><div><div className="sub">Number</div>{data.number || '—'}</div><div><div className="sub">Party</div>{data.party || '—'}</div></div>
    {(data.cancelled || data.optional) && <Notice tone="warn">{data.cancelled ? 'Cancelled voucher — not counted.' : 'Optional voucher — not counted.'}</Notice>}
    {data.narration && <p className="sub">“{data.narration}”</p>}
    <table><thead><tr><th>Ledger</th><th className="r">Debit</th><th className="r">Credit</th></tr></thead><tbody>
      {data.entries.map((e: any, i: number) => <tr key={i}><td>{e.ledger}</td><td className="r">{e.amount > 0 ? inrFull(e.amount) : ''}</td><td className="r">{e.amount < 0 ? inrFull(-e.amount) : ''}</td></tr>)}
    </tbody></table>
    {data.inventory?.length > 0 && <table><thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Amount</th></tr></thead><tbody>
      {data.inventory.map((l: any, i: number) => <tr key={i}><td>{l.item}</td><td className="r">{l.qty} {l.unit ?? ''}</td><td className="r">{inrFull(l.rate)}</td><td className="r">{inrFull(l.amount)}</td></tr>)}
    </tbody></table>}
  </div>;
}

/** A figure the user can click to see where it came from. */
export function Traced({ ledger, figure, label, children }: { ledger?: string; figure?: string; label?: string; children: ReactNode }) {
  const t = useTrace();
  return <button className="link traced" onClick={() => (ledger ? t.ledger(ledger) : figure && t.figure(figure, label))}>{children}</button>;
}

export function NumInput({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return <input inputMode="decimal" {...rest} value={value} onChange={(e) => onChange(e.target.value)} />;
}

/* ───────────── dashboard building blocks ───────────── */

/** Collapsible section: the way detail is kept out of the way until someone asks for it. */
export function Section({ title, sub, right, open: initial = false, num, children }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; open?: boolean; num?: number; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return <section className={`sec ${open ? 'open' : ''}`}>
    <button className="sh" aria-expanded={open} onClick={() => setOpen(!open)}>
      <ChevronRight className="lu chev" />{num != null && <span className="num-pill">{num}</span>}
      <span className="ti">{title}</span>{sub && <span className="su grow">{sub}</span>}{!sub && <span className="grow" />}
      {right && <span onClick={(e) => e.stopPropagation()}>{right}</span>}
    </button>
    {open && <div className="sb">{children}</div>}
  </section>;
}

export function Spark({ data, color = '#4f46e5', w = 84, h = 28 }: { data: number[]; color?: string; w?: number; h?: number }) {
  const d = data.filter((x) => Number.isFinite(x));
  if (d.length < 2) return null;
  const min = Math.min(...d), max = Math.max(...d), span = max - min || 1;
  const pts = d.map((v, i) => [(i / (d.length - 1)) * (w - 4) + 2, h - 3 - ((v - min) / span) * (h - 6)]);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden><path d={`${line} L${w - 2},${h} L2,${h} Z`} fill={color} opacity=".08" /><path d={line} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" /><circle cx={last[0]} cy={last[1]} r="2.2" fill={color} /></svg>;
}

/** Change chip: compares the latest value with the average of the same number of earlier points. */
export function Delta({ cur, prev, goodWhenUp = true, label }: { cur: number | null | undefined; prev: number | null | undefined; goodWhenUp?: boolean; label?: string }) {
  if (cur == null || prev == null || !Number.isFinite(cur) || !Number.isFinite(prev) || prev === 0) return null;
  const ch = (cur - prev) / Math.abs(prev);
  if (Math.abs(ch) < 0.005) return <span className="chip flat">≈ flat</span>;
  const up = ch > 0, good = up === goodWhenUp;
  return <span className={`chip ${good ? 'up' : 'down'}`}>{up ? <TrendingUp className="lu" style={{ width: 12, height: 12 }} /> : <TrendingDown className="lu" style={{ width: 12, height: 12 }} />}{Math.abs(ch * 100).toFixed(Math.abs(ch) < 0.1 ? 1 : 0)}%{label ? <span style={{ fontWeight: 450, marginLeft: 3, opacity: .8 }}>{label}</span> : null}</span>;
}

export function Kpi({ label, value, trend, delta, sub, tone = '', spark, onClick, hint }: { label: ReactNode; value: ReactNode; trend?: number[]; delta?: ReactNode; sub?: ReactNode; tone?: string; spark?: number[]; onClick?: () => void; hint?: string }) {
  return <div className={`kpi ${tone} ${onClick ? 'clickable' : ''}`} onClick={onClick} title={hint}>
    <div className="l">{label}</div><div className="v">{value}</div>
    <div className="f">{delta}{sub && <span>{sub}</span>}</div>
    {(spark ?? trend) && <Spark data={(spark ?? trend)!} color={tone === 'bad' ? '#ef4444' : '#4f46e5'} />}
  </div>;
}

export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return <div className="seg" role="tablist">{options.map(([k, l]) => <button key={k} className={k === value ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>;
}

/** Last-N vs previous-N comparison helper for monthly series. */
export function cmp(series: number[] | undefined, n = 3): { cur: number; prev: number } | null {
  if (!series || series.length < n * 2) return null;
  const sum = (a: number[]) => a.reduce((t, x) => t + x, 0);
  return { cur: sum(series.slice(-n)), prev: sum(series.slice(-n * 2, -n)) };
}
