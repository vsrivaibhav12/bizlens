import { useState } from 'react';
import { api } from '../api';
import { inr } from '../fmt';
import { Badge, Empty } from '../ui';

const METRIC_FOR_AREA: Record<string, string> = { customers: 'dso', stock: 'deadStockShare', liquidity: 'cashRunway', cash: 'cashRunway', costs: 'fcPct', concentration: 'topCustShare', profitability: 'opPct', leverage: 'deRatio', breakeven: 'opPct', leakage: 'fcPct', products: 'grossMargin' };
export const SEV_LABEL: Record<string, string> = { critical: 'Act now', warning: 'Watch', info: 'Note', positive: 'Strength' };

export function Findings({ items, limit, companyId, staff, onTracked }: { items: any[]; limit?: number; companyId?: number; staff?: boolean; onTracked?: () => void }) {
  const [tracked, setTracked] = useState<Record<string, boolean>>({});
  const list = limit ? items.slice(0, limit) : items;
  if (!list.length) return <Empty>Nothing to flag here.</Empty>;
  const track = async (f: any) => {
    await api(`/api/companies/${companyId}/actions`, { body: { findingId: f.id, title: f.title, advice: f.action ?? f.detail, metricKey: METRIC_FOR_AREA[f.area] } });
    setTracked({ ...tracked, [f.id]: true }); onTracked?.();
  };
  return <div>{list.map((f) => <div key={f.id} className={`finding ${f.severity}`}>
    <div className="sev" />
    <div><div className="t">{f.title} <Badge tone={f.severity}>{SEV_LABEL[f.severity] ?? f.severity}</Badge></div>
      <div className="d">{f.detail}</div>{f.action && <div className="a"><b>Do this:</b> {f.action}</div>}</div>
    <div className="right" style={{ minWidth: 96 }}>
      {f.impact > 0 && <div className="small muted">≈ {inr(f.impact)} / yr</div>}
      {staff && companyId && f.severity !== 'positive' && (tracked[f.id] ? <span className="small pos">Tracking ✓</span> : <button className="btn small" onClick={() => track(f)}>Track</button>)}
    </div>
  </div>)}</div>;
}

export function Gauge({ value, max, label, band }: { value: number; max: number; label: string; band?: string }) {
  const r = 54, circ = 2 * Math.PI * r, frac = Math.max(0, Math.min(1, value / max));
  const color = frac >= 0.7 ? '#10b981' : frac >= 0.45 ? '#f59e0b' : '#ef4444';
  return <svg className="score-ring" viewBox="0 0 140 140" width="150" height="150" role="img" aria-label={`${label} ${Math.round(value)} of ${max}`}>
    <circle cx="70" cy="70" r={r} fill="none" stroke="#efede6" strokeWidth="12" />
    <circle cx="70" cy="70" r={r} fill="none" stroke={color} strokeWidth="12" strokeLinecap="round" strokeDasharray={`${circ * frac} ${circ}`} transform="rotate(-90 70 70)" />
    <text x="70" y="78" textAnchor="middle" fontSize="34" fontWeight="650" fill="#0f172a">{Math.round(value)}</text>
    <text x="70" y="97" textAnchor="middle" fontSize="11" fill="#94a3b8">of {max}</text>
  </svg>;
}

export const LEVEL_TONE = (l?: string) => (l === 'good' || l === 'strong' ? 'good' : l === 'bad' || l === 'weak' || l === 'critical' ? 'bad' : l === 'warn' || l === 'medium' || l === 'watch' || l === 'moderate' ? 'warn' : '');

/* ───────────── business-health sections (five numbered areas) ───────────── */
import { useState as useStateH } from 'react';
import { ChevronRight as Chev } from 'lucide-react';
import { Badge as BadgeH, Card as CardH } from '../ui';

const AGE_COLORS = ['#a5b4fc', '#818cf8', '#f59e0b', '#ef4444'];
const AGE_LABELS = ['0–30 d', '31–60 d', '61–90 d', '90+ d'];

function HealthRow({ it }: { it: any }) {
  const [open, setOpen] = useStateH(false);
  const more = it.interpretation || it.facts?.length;
  return <div className="hitem">
    <div className="nm" style={{ cursor: more ? 'pointer' : 'default' }} onClick={() => more && setOpen(!open)}>{more && <Chev className="lu" style={{ width: 14, height: 14, marginRight: 4, verticalAlign: -2, transition: 'transform .15s', transform: open ? 'rotate(90deg)' : 'none', color: '#94a3b8' }} />}{it.title} <BadgeH tone={LEVEL_TONE(it.level)}>{it.label}</BadgeH></div>
    <div className="hv num">{it.headline}</div>
    <div className="nar">{it.narrative}</div>
    {it.ageing && (() => { const tot = it.ageing.reduce((t: number, x: number) => t + x, 0) || 1; return <>
      <div className="agebar">{it.ageing.map((v: number, i: number) => <i key={i} style={{ width: `${(v / tot) * 100}%`, background: AGE_COLORS[i] }} />)}</div>
      <div className="agelegend">{it.ageing.map((v: number, i: number) => <span key={i} style={{ ['--c' as any]: AGE_COLORS[i] }}>{AGE_LABELS[i]} · {Math.round((v / tot) * 100)}%</span>)}</div></>; })()}
    {open && it.interpretation && <div className="int">{it.interpretation}</div>}
    {open && it.facts?.length > 0 && <div className="facts">{it.facts.map((f: any) => <span key={f.label}>{f.label}: <b className="num">{f.value}</b></span>)}</div>}
  </div>;
}

export function HealthCards({ view }: { view: any }) {
  if (!view) return null;
  return <div className="stack">
    <div className="row wrap"><h3>Business health</h3><BadgeH tone={LEVEL_TONE(view.overall.level)}>{view.overall.label}</BadgeH><span className="sub grow">{view.summary.join(' ')}</span></div>
    <div className="grid g2 span-last">{view.sections.map((s: any) => <CardH key={s.key} title={<span className="row gap8"><span className="num-pill">{s.n}</span>{s.title}</span>}>{s.items.map((it: any) => <HealthRow key={it.id} it={it} />)}</CardH>)}</div>
  </div>;
}
