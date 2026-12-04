import { breakEvenDays, computeReport, computeScore, DEFAULT_THRESHOLDS, rate, validateInputs, wcCycle, type ClassicInputs, type Report, type Score, type Thresholds } from './classic.ts';
import { forecastSeries, type SeriesForecast } from './forecast.ts';
import { classicFindings, rank } from './insights.ts';
import type { Metrics } from './alerts.ts';
import type { Finding } from './types.ts';

export interface ManualPeriod { id?: number; periodEnd: string; label: string; months: number; inputs: ClassicInputs }

import { healthSections, type HealthView } from './health.ts';
export interface ManualBundle {
  healthView: HealthView | null;
  mode: 'manual';
  company: string; periodLabel: string;
  errors: string[];
  report: Report | null; score: Score | null;
  wc: ReturnType<typeof wcCycle> | null; breakEven: ReturnType<typeof breakEvenDays> | null;
  ratings: Record<string, { level: string; label: string }> | null;
  findings: Finding[];
  history: { label: string; periodEnd: string; salesMonthly: number; profitMonthly: number; cmPct: number; score: number }[];
  forecast: { sales: SeriesForecast; profit: SeriesForecast } | null;
  metrics: Metrics | null; metricsHistory: Metrics[];
  note: string;
}

/** Analysis for companies without Tally: same KPI/health model, trends from the saved periods. */
export function analyseManual(company: string, periods: ManualPeriod[], thr: Thresholds = DEFAULT_THRESHOLDS): ManualBundle {
  const sorted = [...periods].sort((a, b) => (a.periodEnd < b.periodEnd ? -1 : 1));
  const latest = sorted[sorted.length - 1];
  const empty: ManualBundle = { healthView: null, mode: 'manual', company, periodLabel: '', errors: [], report: null, score: null, wc: null, breakEven: null, ratings: null, findings: [], history: [], forecast: null, metrics: null, metricsHistory: [], note: 'Enter a period to begin.' };
  if (!latest) return empty;
  const errors = validateInputs({ ...latest.inputs, M: latest.months });
  const metricsHistory: Metrics[] = [];
  const history: ManualBundle['history'] = [];
  let prev: Metrics | null = null;
  for (const p of sorted) {
    if (validateInputs({ ...p.inputs, M: p.months }).length) continue;
    const r = computeReport({ ...p.inputs, M: p.months });
    const sc = computeScore(r);
    const wc = wcCycle(r);
    const m: Metrics = {
      period: p.periodEnd.slice(0, 7), sales: r.monthly.Rm, netProfit: r.totals.opTotal, grossMargin: r.monthly.cmPct, cmPct: r.monthly.cmPct, opPct: r.monthly.opPct, fcPct: r.monthly.fcPct,
      fixedMonthly: r.monthly.FCm, dso: wc.dso || null, dio: wc.dio || null, dpo: wc.dpo || null, cashRunway: r.health.cashRunway, deRatio: r.health.deRatio, cash: r.bs.cash,
      topCustShare: r.health.topCust != null ? r.health.topCust / 100 : null, overdueShare: null, deadStockShare: null,
      salesGrowth: prev && prev.sales > 0 ? r.monthly.Rm / prev.sales - 1 : null, score: sc.total, shortfallWeek: null
    };
    prev = m; metricsHistory.push(m);
    history.push({ label: p.label, periodEnd: p.periodEnd, salesMonthly: r.monthly.Rm, profitMonthly: r.totals.actualPL / r.totals.M, cmPct: r.monthly.cmPct, score: sc.total });
  }
  if (errors.length) return { ...empty, errors, periodLabel: latest.label, history, metricsHistory, note: 'Fix the highlighted input errors to see the analysis.' };
  const report = computeReport({ ...latest.inputs, M: latest.months });
  const wc = wcCycle(report);
  const findings = rank(classicFindings(report, thr));
  const forecast = history.length >= 3 ? { sales: forecastSeries(history.map((h) => h.salesMonthly), 6), profit: forecastSeries(history.map((h) => h.profitMonthly), 6) } : null;
  return {
    mode: 'manual', healthView: healthSections(report, thr), company, periodLabel: latest.label, errors: [], report, score: computeScore(report), wc, breakEven: breakEvenDays(report),
    ratings: { cashRunway: rate('cashRunway', report.health.cashRunway, thr), deRatio: rate('deRatio', report.health.deRatio, thr, { isDebtFree: report.health.isDebtFree }), icr: rate('icr', report.health.icr, thr, { isInterestFree: report.health.isInterestFree }), profit: rate('profit', report.monthly.opPct), mos: rate('mos', report.monthly.mosPct) },
    findings, history, forecast, metrics: metricsHistory[metricsHistory.length - 1] ?? null, metricsHistory,
    note: history.length < 3 ? 'Add at least 3 periods to unlock history-based forecasts. Customer, product, leakage and cash-forecast analyses need Tally data.' : 'Customer, product, leakage and cash-forecast analyses need Tally data.'
  };
}
