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
  const color = frac >= 0.7 ? '#1b7f4b' : frac >= 0.45 ? '#c98a1b' : '#b3261e';
  return <svg className="score-ring" viewBox="0 0 140 140" width="150" height="150" role="img" aria-label={`${label} ${Math.round(value)} of ${max}`}>
    <circle cx="70" cy="70" r={r} fill="none" stroke="#efede6" strokeWidth="12" />
    <circle cx="70" cy="70" r={r} fill="none" stroke={color} strokeWidth="12" strokeLinecap="round" strokeDasharray={`${circ * frac} ${circ}`} transform="rotate(-90 70 70)" />
    <text x="70" y="72" textAnchor="middle" fontSize="30" fill="#1a2230">{Math.round(value)}</text>
    <text x="70" y="92" textAnchor="middle" fontSize="11" fill="#667082">{band ?? `of ${max}`}</text>
  </svg>;
}

export const LEVEL_TONE = (l?: string) => (l === 'good' || l === 'strong' ? 'good' : l === 'bad' || l === 'weak' || l === 'critical' ? 'bad' : l === 'warn' || l === 'medium' || l === 'watch' || l === 'moderate' ? 'warn' : '');
