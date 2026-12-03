import { useState, type ReactNode } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { inr } from './fmt';
import type { PageKey, PageStory } from './story';

/** Page frame: one message per page header, actions at the right. */
export function Page({ title, sub, actions, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <div className="pg">
    <header className="pg-h"><div><h1 className="pg-t">{title}</h1>{sub && <p className="pg-s">{sub}</p>}</div>{actions && <div className="pg-a">{actions}</div>}</header>
    <div className="stack24">{children}</div>
  </div>;
}

/** A titled block. Panels carry one idea each. */
export function Panel({ title, sub, right, children, flush, id }: { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; flush?: boolean; id?: string }) {
  return <section className={`panel ${flush ? 'flush' : ''}`} id={id}>
    {(title || right) && <header className="panel-h"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>{right}</header>}
    {children}
  </section>;
}

/** A ruled strip of headline numbers. Not boxes: hairlines between figures. */
export function Strip({ children, cols, className = '' }: { children: ReactNode; cols?: number; className?: string }) {
  return <div className={`strip ${className}`} style={cols ? ({ ['--cols' as any]: cols }) : undefined}>{children}</div>;
}
export function Fig({ label, value, sub, tone = '', onClick, hint, badge }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: '' | 'good' | 'warn' | 'bad'; onClick?: () => void; hint?: string; badge?: ReactNode }) {
  const Tag: any = onClick ? 'button' : 'div';
  return <Tag className={`fig ${tone} ${onClick ? 'tap' : ''}`} onClick={onClick} title={hint}>
    <span className="fig-l">{label}{badge}</span><span className="fig-v">{value}</span>{sub && <span className="fig-s">{sub}</span>}
  </Tag>;
}

/** Actual / estimated / forecast always look different. */
export const Est = ({ children = 'Estimated', title }: { children?: ReactNode; title?: string }) => <span className="tag est" title={title ?? 'Worked out from other figures, not read directly from Tally'}>{children}</span>;
export const Fcst = ({ children = 'Forecast' }: { children?: ReactNode }) => <span className="tag fcst" title="Looks ahead: not a recorded figure">{children}</span>;
export const Tag = ({ tone = '', children, title }: { tone?: string; children: ReactNode; title?: string }) => <span className={`tag ${tone}`} title={title}>{children}</span>;

/** "How is this calculated?": definitions stay out of the way until asked for. */
export function How({ title = 'How is this calculated?', children }: { title?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <div className={`how ${open ? 'open' : ''}`}>
    <button onClick={() => setOpen(!open)} aria-expanded={open}><Info className="lu" />{title}<ChevronDown className="lu chev" /></button>
    {open && <div className="how-b">{children}</div>}
  </div>;
}

/** The ₹100 view: one square per rupee, coloured by where it goes. */
export function Waffle({ parts }: { parts: { label: string; value: number; kind: 'variable' | 'fixed' | 'tax' | 'profit' | 'other' }[] }) {
  const pos = parts.filter((p) => p.kind !== 'other' && p.value > 0);
  const loss = parts.find((p) => p.kind === 'profit' && p.value < 0);
  const cells: string[] = [];
  let total = 0;
  pos.forEach((p) => { const n = Math.round(p.value); for (let i = 0; i < n; i++) cells.push(p.kind); total += n; });
  while (cells.length > 100) cells.pop();
  while (cells.length < 100) cells.push('empty');
  void total;
  return <div className="waffle-wrap">
    <div className="waffle" role="img" aria-label={parts.map((p) => `₹${Math.round(p.value)} ${p.label}`).join(', ')}>{cells.map((k, i) => <i key={i} className={`w-${k}`} />)}</div>
    <ul className="waffle-key">
      {parts.map((p) => <li key={p.label} className={`k-${p.kind}`}><i /><span><b className="num">₹{Math.abs(Math.round(p.value * 10) / 10)}</b>{p.value < 0 && p.kind === 'profit' ? ' lost' : ''}<em>{p.label}</em></span></li>)}
      {loss && <li className="waffle-note">Costs are higher than sales, so there is no profit to show.</li>}
    </ul>
  </div>;
}

export function Spark({ data, color = '#0b6e63', w = 84, h = 26, dashLast = false }: { data: number[]; color?: string; w?: number; h?: number; dashLast?: boolean }) {
  const d = data.filter((x) => Number.isFinite(x));
  if (d.length < 2) return null;
  const min = Math.min(...d), max = Math.max(...d), span = max - min || 1;
  const pts = d.map((v, i) => [(i / (d.length - 1)) * (w - 4) + 2, h - 3 - ((v - min) / span) * (h - 6)]);
  const path = (a: number[][]) => a.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  return <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
    <path d={path(dashLast ? pts.slice(0, -1) : pts)} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    {dashLast && <path d={path(pts.slice(-2))} fill="none" stroke={color} strokeWidth="1.4" strokeDasharray="2 2.5" opacity=".7" />}
  </svg>;
}

export function Skeleton({ h = 120 }: { h?: number }) { return <div className="skel" style={{ height: h }} aria-busy="true" aria-label="Loading" />; }

export function Progress({ value, tone = '' }: { value: number; tone?: string }) {
  return <div className={`prog ${tone}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}><i style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>;
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return <div className="tabs2" role="tablist">{options.map(([k, l]) => <button key={k} role="tab" aria-selected={k === value} className={k === value ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>;
}

export const rupees = (v: number | null | undefined) => inr(v);

export function Empty2({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty2"><h3>{title}</h3>{children && <p>{children}</p>}{action}</div>;
}

/** The shared layout of every owner page: the answer, a chart, what it means, what you can do, then detail. */
export function QuestionPage({ s, figures, chart, children, actions }: { s: PageStory; figures?: ReactNode; chart?: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  const id = /#\/c\/(\d+)/.exec(window.location.hash)?.[1];
  const go = (p?: PageKey) => (p && id ? `#/c/${id}/${p}` : undefined);
  return <Page title={s.question} actions={actions}>
    <p className={`answer ${s.answer.tone ?? ''}`}>{s.answer.text}</p>
    {figures}
    {chart && <Panel>{chart}</Panel>}
    {s.meaning.length > 0 && <Panel title="What this means">
      <ul className="say">{s.meaning.map((m, i) => <li key={i} className={m.tone ?? ''}><span className="mk" /><span>{m.text}</span></li>)}</ul>
    </Panel>}
    {s.actions.length > 0 && <Panel title="What you can do">
      <ul className="acts">{s.actions.map((a, i) => {
        const href = go(a.page);
        return <li key={i}>{href ? <a href={href} className="act-t">{a.text}</a> : <span className="act-t">{a.text}</span>}
          {a.impactPerYear != null && <span className="act-v num" title={a.basis}>about {inr(a.impactPerYear)} a year</span>}</li>;
      })}</ul>
    </Panel>}
    {children}
    {s.caveats.length > 0 && <div className="caveats">{s.caveats.map((c) => <p key={c} className="sub">{c}</p>)}</div>}
  </Page>;
}
