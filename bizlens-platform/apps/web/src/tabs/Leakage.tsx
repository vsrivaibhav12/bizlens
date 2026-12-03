import type { TabProps } from '../pages/Workspace';
import { Card, Notice } from '../ui';
import { inr } from '../fmt';
import { Findings } from './common';

export function Leakage({ a, c, staff, reload }: TabProps) {
  const total = a.leakage.reduce((t: number, f: any) => t + (f.impact || 0), 0);
  return <div className="stack">
    <Notice tone={a.leakage.length ? 'warn' : 'good'}>{a.leakage.length ? `Found ${a.leakage.length} place${a.leakage.length > 1 ? 's' : ''} where money may be leaking — roughly ${inr(total)} a year.` : 'Nothing suspicious found: no unusual rate creep, duplicate bills or odd journals.'}</Notice>
    <Card title="What we checked"><p className="sub">Supplier rates creeping up · expenses growing faster than sales · costs growing a share of sales · the same bill entered twice · large journal entries with vague narrations. Open any finding’s ledger from the P&amp;L to see the vouchers behind it.</p></Card>
    <Card title="Findings"><Findings items={a.leakage} companyId={c.id} staff={staff} onTracked={reload} /></Card>
  </div>;
}
