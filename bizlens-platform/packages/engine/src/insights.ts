import { DEFAULT_THRESHOLDS, type Report, type Thresholds } from './classic.ts';
import type { Finding } from './types.ts';
import { fmtInr, fmtPct } from './util.ts';

/** Rule-based findings from the classic KPI model (used for manual-entry and Tally companies alike). */
export function classicFindings(r: Report, thr: Thresholds = DEFAULT_THRESHOLDS): Finding[] {
  const { monthly: m, bs, health: h } = r;
  const f: Finding[] = [];
  const add = (x: Finding) => f.push(x);
  const annual = (v: number) => Math.abs(v) * 12;

  if (m.opProfit < 0) add({ id: 'op-loss', area: 'profitability', severity: 'critical', title: 'Operating loss', impact: annual(m.opProfit), detail: `The business loses ${fmtInr(-m.opProfit)} a month before interest on a run-rate basis; revenue does not cover costs.`, action: 'Fix pricing and cut non-essential costs within 30 days.' });
  else if (m.opPct < 0.05) add({ id: 'thin-margin', area: 'profitability', severity: 'warning', title: 'Thin operating margin', impact: m.Rm * 0.03 * 12, detail: `Operating margin is only ${fmtPct(m.opPct)}; a small sales dip pushes it into loss.`, action: 'Improve pricing or variable-cost control.' });
  else if (m.opPct >= 0.15) add({ id: 'strong-margin', area: 'profitability', severity: 'positive', title: 'Strong operating margin', impact: 0, detail: `${fmtPct(m.opPct)} operating margin gives a good buffer.` });

  if (m.mosPct < 0) add({ id: 'below-be', area: 'breakeven', severity: 'critical', title: 'Sales are below break-even', impact: annual(m.mos), detail: `Sales are ${fmtPct(-m.mosPct)} below break-even; ${fmtInr(-m.mos)} more per month is needed.`, action: 'Plan a 90-day path to break-even.' });
  else if (m.mosPct < 0.1) add({ id: 'low-mos', area: 'breakeven', severity: 'warning', title: 'Low safety margin', impact: 0, detail: `Only ${fmtPct(m.mosPct)} between current sales and break-even.` });
  else if (m.mosPct >= 0.25) add({ id: 'good-mos', area: 'breakeven', severity: 'positive', title: 'Healthy safety margin', impact: 0, detail: `Sales could fall ${fmtPct(m.mosPct)} before reaching break-even.` });

  if (m.cmPct < 0.2) add({ id: 'low-cm', area: 'costs', severity: 'critical', title: 'Low contribution margin', impact: m.Rm * 0.03 * 12, detail: `Contribution margin is ${fmtPct(m.cmPct)}, leaving little to cover fixed costs.`, action: 'Review pricing and variable costs.' });
  else if (m.cmPct >= 0.4) add({ id: 'good-cm', area: 'costs', severity: 'positive', title: 'Strong contribution margin', impact: 0, detail: `${fmtPct(m.cmPct)} contribution margin.` });
  if (m.fcPct > 0.4) add({ id: 'high-fc', area: 'costs', severity: 'warning', title: 'High fixed-cost load', impact: m.FCm * 0.05 * 12, detail: `Fixed costs consume ${fmtPct(m.fcPct)} of sales.`, action: 'Convert fixed costs to variable where possible.' });

  if (h.cashRunway != null) {
    if (h.cashRunway < thr.cashHigh) add({ id: 'cash-critical', area: 'liquidity', severity: 'critical', title: 'Critical cash position', impact: m.FCm * (thr.cashGood - h.cashRunway), detail: `Cash covers only ${h.cashRunway.toFixed(1)} months of fixed costs.`, action: 'Accelerate collections and arrange a standby credit line.' });
    else if (h.cashRunway < thr.cashGood) add({ id: 'cash-limited', area: 'liquidity', severity: 'warning', title: 'Limited cash runway', impact: 0, detail: `${h.cashRunway.toFixed(1)} months of runway; aim for ${thr.cashGood}+.` });
    else add({ id: 'cash-ok', area: 'liquidity', severity: 'positive', title: 'Comfortable cash position', impact: 0, detail: `${h.cashRunway.toFixed(1)} months runway.` });
  }
  if (bs.wc < 0) add({ id: 'neg-wc', area: 'liquidity', severity: h.wcIntentional ? 'positive' : 'warning', title: h.wcIntentional ? 'Strategic negative working capital' : 'Negative working capital', impact: 0, detail: `Working capital is ${fmtInr(bs.wc)}.` });
  else if (bs.wcSalesRatio > thr.wcSalesHigh) add({ id: 'high-wc', area: 'liquidity', severity: 'warning', title: 'High working-capital need', impact: bs.wc * 0.12, detail: `Working capital of ${fmtInr(bs.wc)} is ${bs.wcSalesRatio.toFixed(0)}% of annual sales.`, action: 'Tighten collections and inventory.' });

  if (h.isDebtFree) add({ id: 'debt-free', area: 'leverage', severity: 'positive', title: 'Debt-free', impact: 0, detail: 'No borrowings.' });
  else if (h.deRatio != null && h.deRatio > thr.deLow) add({ id: 'high-lev', area: 'leverage', severity: 'critical', title: 'High leverage', impact: bs.totalDebt * 0.1, detail: `Debt/equity is ${h.deRatio.toFixed(2)}×.`, action: 'Prioritise debt reduction.' });
  else if (h.deRatio != null && h.deRatio > thr.deHigh) add({ id: 'mod-lev', area: 'leverage', severity: 'warning', title: 'Moderate leverage', impact: 0, detail: `Debt/equity ${h.deRatio.toFixed(2)}×.` });
  if (!h.isInterestFree && h.icr != null) {
    if (h.icr < thr.icrHigh) add({ id: 'weak-icr', area: 'leverage', severity: 'critical', title: 'Weak interest cover', impact: m.INTm * 12, detail: `Operating profit covers interest only ${h.icr.toFixed(2)}×.`, action: 'Reduce debt or lift profits before further borrowing.' });
    else if (h.icr < thr.icrLow) add({ id: 'tight-icr', area: 'leverage', severity: 'warning', title: 'Tight interest cover', impact: 0, detail: `${h.icr.toFixed(2)}× interest cover; aim for ${thr.icrLow}×+.` });
  }
  if (h.topCust != null) {
    if (h.topCust > thr.concHigh) add({ id: 'cust-conc-hi', area: 'concentration', severity: 'critical', title: 'High customer concentration', impact: m.Rm * (h.topCust / 100) * 0.2 * 12, detail: `Top customers are ${h.topCust}% of sales.`, action: 'Add new accounts.' });
    else if (h.topCust > thr.concMed) add({ id: 'cust-conc-mid', area: 'concentration', severity: 'warning', title: 'Moderate customer concentration', impact: 0, detail: `${h.topCust}% of sales from top customers.` });
  }
  if (h.arAgeing) {
    const t = h.arAgeing.d0_30 + h.arAgeing.d31_60 + h.arAgeing.d61_90 + h.arAgeing.d90p;
    const p90 = t > 0 ? h.arAgeing.d90p / t : 0;
    if (p90 > 0.2) add({ id: 'ar-old', area: 'discipline', severity: 'critical', title: 'Poor collection discipline', impact: h.arAgeing.d90p, detail: `${(p90 * 100).toFixed(0)}% of receivables are over 90 days.`, action: 'Stricter credit policy and weekly follow-up.' });
    else if (p90 > 0.1) add({ id: 'ar-aging', area: 'discipline', severity: 'warning', title: 'Receivables ageing', impact: h.arAgeing.d90p, detail: `${(p90 * 100).toFixed(0)}% over 90 days.` });
  }
  if (bs.realNetworth <= 0) add({ id: 'neg-nw', area: 'networth', severity: 'critical', title: 'Negative networth', impact: -bs.realNetworth, detail: `Liabilities exceed assets by ${fmtInr(-bs.realNetworth)}.` });
  else if (bs.eq > 0 && bs.realNetworth > bs.eq * 1.5) add({ id: 'nw-strong', area: 'networth', severity: 'positive', title: 'Strong value creation', impact: 0, detail: `Real networth is ${(((bs.realNetworth - bs.eq) / bs.eq) * 100).toFixed(0)}% above equity.` });
  return f;
}

export const rank = (f: Finding[]): Finding[] => {
  const order = { critical: 0, warning: 1, info: 2, positive: 3 } as const;
  return [...f].sort((a, b) => order[a.severity] - order[b.severity] || b.impact - a.impact);
};
