import type { TabProps } from '../pages/Workspace';
import { Section } from '../ui';
import { inr } from '../fmt';
import { Bridge } from './Bridge';
import { Forecast } from './Forecast';
import { Simulator } from './Simulator';

/** One page for everything forward-looking: where profit went, the forecasts, budget and the what-if tools. */
export function CashOutlook(props: TabProps) {
  const { a } = props;
  const tally = a.mode === 'tally';
  return <div className="stack">
    {tally && <Section open title="Where did the profit go?" sub={a.bridge.headline}><Bridge {...props} /></Section>}
    <Section open title={tally ? 'Forecast & budget' : 'Trend & outlook'} sub={tally && a.cash13 ? `Lowest cash in 13 weeks: ${inr(a.cash13.minCash)}` : undefined}><Forecast {...props} /></Section>
    <Section title="What-if simulator" sub="Hire, raise prices, lose a customer — see the 12-month effect"><Simulator {...props} /></Section>
  </div>;
}
