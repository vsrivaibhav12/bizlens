import type { TabProps } from '../pages/Workspace';
import { Card, Notice, Money } from '../ui';
import { Chart, COLORS } from '../chart';
import { inr } from '../fmt';

export function Bridge({ a }: TabProps) {
  const b = a.bridge;
  // waterfall: invisible base + visible delta
  let run = 0;
  const cats: string[] = [], base: number[] = [], up: number[] = [], down: number[] = [], total: number[] = [];
  for (const s of b.steps.filter((x: any) => x.kind === 'start' || x.kind === 'end' || Math.abs(x.amount) > 0.5)) {
    cats.push(s.label);
    if (s.kind === 'end') { base.push(0); up.push(0); down.push(0); total.push(s.amount); continue; }
    if (s.kind === 'start') { run = s.amount; base.push(0); up.push(0); down.push(0); total.push(s.amount); continue; }
    const next = run + s.amount;
    base.push(Math.min(run, next)); up.push(s.amount > 0 ? s.amount : 0); down.push(s.amount < 0 ? -s.amount : 0); total.push(0); run = next;
  }
  return <div className="stack">
    <Notice tone={b.profit > 0 && b.cashChange < 0 ? 'warn' : ''}>{b.headline}</Notice>
    <Card title="From opening cash to closing cash"><Chart height={300} option={{
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => inr(v) },
      grid: { left: 8, right: 14, top: 20, bottom: 70, containLabel: true },
      xAxis: { type: 'category', data: cats, axisLabel: { interval: 0, rotate: 28, fontSize: 11, color: '#94a3b8' } },
      series: [{ type: 'bar', stack: 's', data: base, itemStyle: { color: 'transparent' }, tooltip: { show: false } }, { name: 'Increase', type: 'bar', stack: 's', data: up, itemStyle: { color: COLORS.green } }, { name: 'Decrease', type: 'bar', stack: 's', data: down, itemStyle: { color: COLORS.red } }, { name: 'Balance', type: 'bar', stack: 's', data: total, itemStyle: { color: COLORS.navy } }]
    }} /></Card>
    <Card title="Step by step"><table><thead><tr><th>Step</th><th>What it means</th><th className="r">Amount</th></tr></thead><tbody>
      {b.steps.filter((s: any) => s.kind === 'start' || s.kind === 'end' || Math.abs(s.amount) > 0.5).map((s: any) => <tr key={s.key} style={s.kind === 'start' || s.kind === 'end' ? { fontWeight: 650 } : undefined}><td>{s.label}</td><td className="small muted">{s.hint ?? ''}</td><td className="r"><Money v={s.amount} full /></td></tr>)}
    </tbody></table>
      {Math.abs(b.residual) > 1 && <p className="sub">Unexplained: {inr(b.residual)}</p>}</Card>
  </div>;
}
