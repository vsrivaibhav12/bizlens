import type { TabProps } from '../pages/Workspace';
import { Section } from '../ui';
import { Alerts } from './Alerts';
import { Benchmarks } from './Benchmarks';

export function ActionsPage(props: TabProps) {
  return <div className="stack">
    <Alerts {...props} />
    <Section title="Peer benchmarks" sub="How you compare with similar businesses, without anyone's data being exposed"><Benchmarks {...props} /></Section>
  </div>;
}
