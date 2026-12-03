import type { TabProps } from '../pages/Workspace';
import { api } from '../api';
import { Badge, Card, Notice, Spinner, useLoad } from '../ui';
import { grp, isNum } from '../fmt';

export function Benchmarks({ c }: TabProps) {
  const { data, loading, error } = useLoad<any>(() => api(`/api/companies/${c.id}/benchmarks`), [c.id]);
  if (loading) return <Spinner />;
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data.available) return <Card><Notice>{data.reason}</Notice><p className="sub" style={{ marginTop: 10 }}>Benchmarks compare you with other <b>{data.industry}</b> companies on this BizLens account. Only anonymous quartiles are shown — never another company’s name or figures. At least 5 peers are needed so nobody can be identified.</p></Card>;
  const fmt = (r: any, v: number | null) => (!isNum(v) ? '—' : r.pct ? `${(v * 100).toFixed(1)}%` : grp(v, 1));
  const tone = (s: string) => (s === 'top quartile' ? 'good' : s === 'above median' ? 'info' : s === 'below median' ? 'warn' : s === 'bottom quartile' ? 'bad' : '');
  return <Card title={`How you compare with ${data.peers} ${data.industry} companies`}>
    <table><thead><tr><th>Measure</th><th className="r">You</th><th className="r">25th percentile</th><th className="r">Median</th><th className="r">75th percentile</th><th>Standing</th></tr></thead><tbody>
      {data.rows.map((r: any) => <tr key={r.key}><td>{r.label}</td><td className="r"><b>{fmt(r, r.mine)}</b></td><td className="r muted">{fmt(r, r.p25)}</td><td className="r muted">{fmt(r, r.median)}</td><td className="r muted">{fmt(r, r.p75)}</td><td><Badge tone={tone(r.standing)}>{r.standing}</Badge></td></tr>)}
    </tbody></table>
    <p className="sub">Peers are other companies in your firm’s BizLens account with the same industry label. Quartiles are anonymous.</p>
  </Card>;
}
