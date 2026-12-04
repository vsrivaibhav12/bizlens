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
