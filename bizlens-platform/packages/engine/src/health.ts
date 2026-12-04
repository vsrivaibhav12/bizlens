// Business-health sections (ported from the original BizLens desktop app): five numbered areas, each with a
// plain-language narrative, an interpretation, the base data behind it and a risk tag. Pure function of the report.
import { rate, type Level, type Report, type Thresholds, DEFAULT_THRESHOLDS } from './classic.ts';
import { fmtInr } from './util.ts';

export interface HealthItem {
  id: string; title: string; headline: string; narrative: string; interpretation: string;
  level: Level; label: string; facts: { label: string; value: string }[];
  /** optional ageing bars: [0-30, 31-60, 61-90, 90+] in rupees */
  ageing?: number[]; ratio?: { value: number; of: number };
}
export interface HealthSection { n: number; key: 'liquidity' | 'discipline' | 'structure' | 'concentration' | 'networth'; title: string; items: HealthItem[] }
export interface HealthView { overall: { level: Level; label: string }; sections: HealthSection[]; summary: string[] }

const x = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? 'n/a' : v.toFixed(d));
const pctOf = (n: number, d: number) => (d > 0 ? (n / d) * 100 : 0);
const TAG: Record<Level, string> = { good: 'Healthy', medium: 'Watch', bad: 'At risk', neutral: 'Not tracked' };

export function healthSections(r: Report, thr: Thresholds = DEFAULT_THRESHOLDS): HealthView {
  const { monthly: m, bs, health: h } = r;
  const tag = (level: Level, label?: string) => ({ level, label: label ?? TAG[level] });
  const risks: Level[] = [];
  const push = (it: HealthItem) => { risks.push(it.level === 'neutral' ? 'medium' : it.level); return it; };

  /* 1 · liquidity */
  const cr = rate('cashRunway', h.cashRunway, thr);
  const cash = push({
    id: 'cash', title: 'Cash runway', headline: h.cashRunway != null ? `${x(h.cashRunway)} months` : 'n/a',
    narrative: `Cash sustains fixed costs for ${h.cashRunway != null ? x(h.cashRunway) : 'n/a'} months.`,
    interpretation: h.cashRunway == null ? '' : h.cashRunway < thr.cashHigh ? 'High short-term liquidity risk. Immediate attention needed.' : h.cashRunway < thr.cashGood ? 'Moderate liquidity position. Consider building cash reserves.' : 'Comfortable cash position to handle operations.',
    ...tag(cr.level, cr.label), facts: [{ label: 'Cash & bank', value: fmtInr(bs.cash) }, { label: 'Monthly outflow', value: fmtInr(h.stressOutflow) }],
    ratio: h.cashRunway != null ? { value: h.cashRunway, of: 10 } : undefined
  });
  const wcLevel: Level = bs.wc < 0 ? (h.wcIntentional ? 'good' : 'medium') : bs.wcSalesRatio > thr.wcSalesHigh ? 'bad' : bs.wcSalesRatio > thr.wcSalesMed ? 'medium' : 'good';
  const wc = push({
    id: 'wc', title: 'Working capital', headline: fmtInr(bs.wc),
    narrative: bs.wc < 0 ? (h.wcIntentional ? `Negative working capital of ${fmtInr(bs.wc)} indicates strategic use of supplier credit.` : `Negative working capital of ${fmtInr(bs.wc)} may require attention.`)
      : bs.wcSalesRatio > thr.wcSalesHigh ? 'A significant portion of cash is locked in receivables and inventory.' : bs.wcSalesRatio > thr.wcSalesMed ? 'Moderate working capital tied up in operations.' : 'Working capital is well managed relative to sales.',
    interpretation: bs.wc < 0 ? (h.wcIntentional ? 'The business is using supplier financing to fund operations, a sign of a strong cash cycle.' : 'Payables exceed receivables and inventory. Check whether this is intended supplier credit or cash-flow pressure.')
      : bs.wcSalesRatio > thr.wcSalesHigh ? 'Working capital requirements are high and may strain liquidity.' : bs.wcSalesRatio > thr.wcSalesMed ? 'Monitor receivables and inventory levels.' : 'Cash conversion cycle appears efficient.',
    ...tag(wcLevel), facts: [{ label: 'Receivables', value: fmtInr(bs.ar) }, { label: 'Inventory', value: fmtInr(bs.inv) }, { label: 'Payables', value: fmtInr(bs.ap) }, { label: 'Net', value: fmtInr(bs.wc) }]
  });

  /* 2 · discipline */
  const ageItem = (kind: 'AR' | 'AP'): HealthItem => {
    const g = kind === 'AR' ? h.arAgeing : h.apAgeing;
    const name = kind === 'AR' ? 'Receivables' : 'Payables';
    if (!g) return push({ id: kind.toLowerCase(), title: name, headline: 'n/a', narrative: `${name} ageing is not available.`, interpretation: kind === 'AR' ? 'Without ageing, overdue collections cannot be seen.' : 'Without ageing, supplier-relationship risk cannot be assessed.', ...tag('neutral'), facts: [] });
    const total = g.d0_30 + g.d31_60 + g.d61_90 + g.d90p;
    const o90 = pctOf(g.d90p, total), o60 = pctOf(g.d61_90, total), a60 = pctOf(g.d61_90 + g.d90p, total);
    let level: Level, interp: string;
    if (kind === 'AR') {
      level = o90 > 20 ? 'bad' : o90 > 10 || o60 > 25 ? 'medium' : 'good';
      interp = o90 > 20 ? 'Critical: high collection risk. Follow up on aged receivables now.' : level === 'medium' ? 'Elevated ageing needs attention. Review credit terms and the collection process.' : 'Collection discipline is healthy with minimal aged receivables.';
    } else {
      level = o90 > 30 ? (h.apStrategic ? 'medium' : 'bad') : o90 > 15 ? 'medium' : 'good';
      interp = h.apStrategic ? (o90 > 30 ? 'Extended terms negotiated with suppliers. Monitor relationships.' : o90 > 15 ? 'Strategic use of supplier credit. Make sure terms are formally agreed.' : 'Payments are current with agreed terms.')
        : (o90 > 30 ? 'Elevated overdue payables may hurt supplier relationships. See whether longer terms can be negotiated.' : o90 > 15 ? 'Some payables are beyond standard terms. Review payment priorities.' : 'Payment discipline appears healthy.');
      void a60;
    }
    return push({ id: kind.toLowerCase(), title: name, headline: `${x(o90)}% over 90 days`, narrative: `${x(o90)}% of ${name.toLowerCase()} are beyond 90 days.`, interpretation: interp, ...tag(level), facts: [{ label: 'Open', value: fmtInr(total) }, { label: 'Over 90 days', value: fmtInr(g.d90p) }], ageing: [g.d0_30, g.d31_60, g.d61_90, g.d90p] });
  };
  const ar = ageItem('AR'), ap = ageItem('AP');

  /* 3 · structure */
  const dr = rate('deRatio', h.deRatio, thr, { isDebtFree: h.isDebtFree });
  const lev = push({
    id: 'leverage', title: 'Leverage (debt ÷ equity)', headline: h.deRatio != null ? `${x(h.deRatio, 2)}×` : h.isDebtFree ? '0×' : 'n/a',
    narrative: h.isDebtFree ? 'The business is free from debt obligations.' : h.deRatio == null ? 'Unable to calculate leverage.' : h.deRatio < thr.deHigh ? 'Strong equity base relative to debt.' : h.deRatio <= thr.deLow ? 'Moderate financial leverage.' : 'Highly leveraged with significant debt.',
    interpretation: h.isDebtFree ? 'Zero debt gives maximum flexibility and removes default risk. A position of strength.' : h.deRatio == null ? '' : h.deRatio < thr.deHigh ? 'Low financial risk with good flexibility.' : h.deRatio <= thr.deLow ? 'Debt is manageable but reduces flexibility.' : 'High financial risk. Prioritise reducing debt.',
    ...tag(dr.level, dr.label), facts: [{ label: 'Debt', value: fmtInr(bs.totalDebt) }, { label: 'Equity', value: fmtInr(bs.eq) }]
  });
  const ic = rate('icr', h.icr, thr, { isInterestFree: h.isInterestFree });
  const icr = push({
    id: 'icr', title: 'Interest cover', headline: h.icr != null ? `${x(h.icr)}×` : h.isInterestFree ? 'No interest' : 'n/a',
    narrative: h.isInterestFree ? 'The business has no interest obligations.' : h.icr == null ? 'Unable to calculate interest cover.' : h.icr < thr.icrHigh ? 'Operating profit barely covers interest.' : h.icr < thr.icrLow ? 'Operating profit covers interest with a limited buffer.' : 'Operating profit comfortably covers interest.',
    interpretation: h.isInterestFree ? 'No interest expense means operating profit is fully retained.' : h.icr == null ? '' : h.icr < thr.icrHigh ? 'High refinancing and default risk. Urgent attention needed.' : h.icr < thr.icrLow ? 'Moderate debt-servicing comfort. Monitor closely.' : 'Good debt-servicing capacity. Low default risk.',
    ...tag(ic.level, ic.label), facts: [{ label: 'Operating profit / month', value: fmtInr(m.opProfit) }, { label: 'Interest / month', value: fmtInr(m.INTm) }]
  });

  /* 4 · concentration */
  const conc = (id: string, title: string, v: number | null, what: string, who: string): HealthItem => {
    const c = rate('concentration', v, thr);
    return push({ id, title, headline: v != null ? `${x(v, 0)}% from top 3` : 'n/a', narrative: v != null ? `${what} is ${v > thr.concHigh ? 'heavily' : 'moderately'} concentrated (${x(v)}% from top ${who}).` : `${title} data not available.`,
      interpretation: v != null ? (v > thr.concHigh ? (id === 'cust' ? 'Losing a major customer could materially hurt operations.' : 'A supplier disruption could significantly affect operations.') : `${id === 'cust' ? 'Customer' : 'Supplier'} base shows reasonable diversification.`) : 'Dependency risk cannot be assessed.',
      ...tag(c.level, c.label), facts: [], ratio: v != null ? { value: v, of: 100 } : undefined });
  };
  const cust = conc('cust', 'Customer concentration', h.topCust, 'Revenue', 'customers');
  const supp = conc('supp', 'Supplier concentration', h.topSupp, 'Purchases', 'suppliers');

  /* 5 · net worth */
  const nw = bs.realNetworth, eq = bs.eq;
  const ratio = eq > 0 ? ((nw - eq) / eq) * 100 : null;
  let nNarr: string, nInt: string, nLevel: Level;
  if (nw <= 0) { nNarr = `Real net worth is negative at ${fmtInr(nw)}.`; nInt = 'Liabilities exceed realisable assets. Focus on building assets and reducing liabilities.'; nLevel = 'bad'; }
  else if (eq <= 0 || ratio == null) { nNarr = `Real net worth of ${fmtInr(nw)}.`; nInt = 'Cannot compare with equity (equity is zero or negative).'; nLevel = 'medium'; }
  else if (nw < eq * 0.975) { nNarr = `Real net worth (${fmtInr(nw)}) is below invested equity (${fmtInr(eq)}).`; nInt = `A ${Math.abs(ratio).toFixed(1)}% gap from equity suggests some value erosion. It may recover with better profitability.`; nLevel = 'medium'; }
  else if (nw <= eq * 1.025) { nNarr = `Real net worth (${fmtInr(nw)}) is at par with invested equity.`; nInt = 'Capital is preserved. There is room to build value through profitable operations.'; nLevel = 'good'; }
  else { nNarr = `Real net worth (${fmtInr(nw)}) exceeds equity by ${ratio.toFixed(1)}%.`; nInt = ratio < 25 ? 'Modest value creation above invested capital.' : ratio < 50 ? 'Healthy value creation beyond the original investment.' : 'Strong value creation, the original investment has multiplied.'; nLevel = 'good'; }
  const net = push({ id: 'networth', title: 'Real net worth', headline: fmtInr(nw), narrative: nNarr, interpretation: nInt, ...tag(nLevel), facts: [{ label: 'Cash', value: fmtInr(bs.cash) }, { label: 'Inventory', value: fmtInr(bs.inv) }, { label: 'Receivables', value: fmtInr(bs.ar) }, { label: 'Fixed assets', value: fmtInr(bs.realisableFA) }, { label: 'Liabilities', value: fmtInr(bs.totalLiabilities) }, { label: 'Equity', value: fmtInr(bs.eq) }] });

  const bad = risks.filter((l) => l === 'bad').length, med = risks.filter((l) => l === 'medium').length;
  const overall = bad >= 3 ? tag('bad', 'High risk') : bad >= 1 || med >= 3 ? tag('medium', 'Watch') : tag('good', 'Healthy');
  const summary: string[] = [];
  if (cash.level === 'bad') summary.push('Liquidity risk is elevated because cash runway is short.');
  if (wc.level === 'bad') summary.push('High working-capital needs strain cash flow.');
  if (ar.level === 'bad') summary.push('Old receivables raise collection risk.');
  if (ap.level === 'bad') summary.push('Overdue payables could strain supplier relationships.');
  if (lev.level === 'bad') summary.push('High leverage increases financial risk.');
  if (icr.level === 'bad') summary.push('Debt servicing is a concern.');
  if (cust.level === 'bad') summary.push('High customer concentration is a structural risk.');
  if (supp.level === 'bad') summary.push('High supplier concentration creates dependency.');
  if (net.level === 'bad') summary.push('Negative real net worth is a critical concern.');
  if (!summary.length) summary.push('Overall financial health appears stable.');

  return { overall, summary, sections: [
    { n: 1, key: 'liquidity', title: 'Liquidity', items: [cash, wc] }, { n: 2, key: 'discipline', title: 'Discipline', items: [ar, ap] },
    { n: 3, key: 'structure', title: 'Structure', items: [lev, icr] }, { n: 4, key: 'concentration', title: 'Concentration', items: [cust, supp] }, { n: 5, key: 'networth', title: 'Net worth', items: [net] }
  ] };
}
