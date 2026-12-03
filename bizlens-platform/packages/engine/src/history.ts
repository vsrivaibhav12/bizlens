import { BooksIndex } from './books.ts';
import { computeBS, toClassicInputs } from './bs.ts';
import { computeReport, computeScore, wcCycle } from './classic.ts';
import { computePL } from './pl.ts';
import type { Metrics } from './alerts.ts';
import type { ClassOverride } from './types.ts';
import { addMonths, monthEnd, monthOf, monthRange, sum } from './util.ts';

/** Month-by-month metrics (trailing-3-month basis) for history charts, alerts and benchmarks. */
export function metricsHistory(ix: BooksIndex, overrides: ClassOverride[] = []): Metrics[] {
  const { books } = ix;
  const months = monthRange(monthOf(books.from), monthOf(books.to));
  const out: Metrics[] = [];
  for (const ym of months) {
    const end = monthEnd(ym) > books.to ? books.to : monthEnd(ym);
    const startYm = addMonths(ym, -2);
    const start = `${startYm}-01` < books.from ? books.from : `${startYm}-01`;
    const pl = computePL(ix, start, end);
    if (pl.revenue <= 0) continue;
    const { inputs, extra } = toClassicInputs(ix, start, end, overrides);
    const report = computeReport(inputs);
    const fixedCash = extra.fixedCashPerMonth;
    if (fixedCash > 0) report.health.cashRunway = report.bs.cash / fixedCash;
    const wc = wcCycle(report, pl.purchases + pl.directExpenses);
    const score = computeScore(report);
    const bs = computeBS(ix, end);
    // top customer share in the window
    const per = new Map<string, number>();
    for (const v of ix.posted) if (v.baseType === 'sales' && v.party && v.date >= start && v.date <= end) {
      per.set(v.party, (per.get(v.party) ?? 0) - sum(v.entries.filter((e) => ix.kindOf(e.ledger) === 'sales').map((e) => e.amount)));
    }
    const tot = sum([...per.values()]);
    const prevIdx = out.length ? out[out.length - 1] : null;
    out.push({
      period: ym, sales: report.monthly.Rm, netProfit: pl.netProfit, grossMargin: pl.grossMargin, cmPct: report.monthly.cmPct, opPct: report.monthly.opPct, fcPct: report.monthly.fcPct,
      fixedMonthly: fixedCash, dso: wc.dso || null, dio: wc.dio || null, dpo: wc.dpo || null, cashRunway: report.health.cashRunway, deRatio: report.health.deRatio, cash: bs.cash + bs.bank,
      topCustShare: tot > 0 ? Math.max(...per.values()) / tot : null, overdueShare: null, deadStockShare: null,
      salesGrowth: prevIdx && prevIdx.sales > 0 ? report.monthly.Rm / prevIdx.sales - 1 : null, score: score.total, shortfallWeek: null
    });
  }
  return out;
}
