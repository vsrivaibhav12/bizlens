import { useState, type ReactNode } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { inr, pct } from './fmt';
import { useTrace } from './ui';
import type { PageKey, PageStory, StoryFigure } from './story';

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
/** How a quoted figure is written: the same units the sentence used. */
export function figureText(f: StoryFigure): string {
  const v = f.value;
  switch (f.unit) {
    case 'rupees': return inr(v);
    case 'rupeesPerMonth': return `${inr(v)} a month`;
    case 'per100': return `₹${Math.round(v)} of every ₹100`;
    case 'percent': return pct(v, Math.abs(v) < 0.1 && v !== 0 ? 1 : 0);
    case 'days': return `${Math.round(v)} days`;
    case 'times': return `${v.toFixed(1)}×`;
    case 'week': return `Week ${Math.round(v)}`;
    default: return String(v);
  }
}

/** The numbers behind one sentence, shown in place. Each can be opened down to the books it is made from. */
function Behind({ id, figures, basis }: { id: string; figures?: StoryFigure[]; basis?: string }) {
  const t = useTrace();
  const open = (f: StoryFigure) => { const s = f.source; if (!s) return; if (s.kind === 'figure') t.figure(s.key, s.label); else if (s.kind === 'ledger') t.ledger(s.name); else t.item(s.name); };
  return <div className="behind" id={id}>
    {basis && <p className="sub" style={{ margin: 0 }}>{basis}</p>}
    {figures && figures.length > 0 && <dl>{figures.map((f) => <div key={f.key}><dt>{f.label ?? f.key}</dt><dd className="num">{figureText(f)}{f.source && <button className="link" onClick={() => open(f)}>See where it comes from</button>}</dd></div>)}</dl>}
  </div>;
}

/** A line of the story that opens in place to show its numbers. No navigation, so the reader keeps their place. */
function Expand({ id, className, children, figures, basis, what }: { id: string; className?: string; children: ReactNode; figures?: StoryFigure[]; basis?: string; what: string }) {
  const [open, setOpen] = useState(false);
  const can = Boolean((figures && figures.length) || basis);
  return <li className={`${className ?? ''} ${open ? 'open' : ''}`}>
    {children}
    {can && <button className="more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? 'Hide' : what}<ChevronDown size={14} aria-hidden /></button>}
    {can && open && <Behind id={id} figures={figures} basis={basis} />}
  </li>;
}

function AnswerNumbers({ s }: { s: PageStory }) {
  const [open, setOpen] = useState(false);
  const id = `why-${s.key}-answer`;
  return <div className="answer-more"><button className="more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show the numbers'}<ChevronDown size={14} aria-hidden /></button>{open && <Behind id={id} figures={s.answer.figures} />}</div>;
}

export function QuestionPage({ s, figures, chart, children, actions }: { s: PageStory; figures?: ReactNode; chart?: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  const id = /#\/c\/(\d+)/.exec(window.location.hash)?.[1];
  const go = (p?: PageKey) => (p && id ? `#/c/${id}/${p}` : undefined);
  return <Page title={s.question} actions={actions}>
    <p className={`answer ${s.answer.tone ?? ''}`}>{s.answer.text}</p>
    {s.answer.figures.length > 0 && <AnswerNumbers s={s} />}
    {figures}
    {chart && <Panel>{chart}</Panel>}
    {s.meaning.length > 0 && <Panel title="What this means">
      <ul className="say">{s.meaning.map((m, i) => <Expand key={i} id={`why-${s.key}-m${i}`} className={m.tone ?? ''} figures={m.figures} what="Show the numbers"><span className="mk" /><span className="tx">{m.text}</span></Expand>)}</ul>
    </Panel>}
    {s.actions.length > 0 && <Panel title="What you can do">
      <ul className="acts">{s.actions.map((a, i) => {
        const href = go(a.page);
        return <Expand key={i} id={`why-${s.key}-a${i}`} basis={a.basis} what="How this is worked out">{href ? <a href={href} className="act-t">{a.text}</a> : <span className="act-t">{a.text}</span>}
          {a.impactPerYear != null && <span className="act-v num">about {inr(a.impactPerYear)} a year</span>}</Expand>;
      })}</ul>
    </Panel>}
    {children}
    {s.caveats.length > 0 && <div className="caveats">{s.caveats.map((c) => <p key={c} className="sub">{c}</p>)}</div>}
  </Page>;
}
