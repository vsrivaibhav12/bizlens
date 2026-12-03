// Port of the original BizLens finance.js (operating KPIs, health ratios, score, WC cycle) so that
// manually-entered companies and Tally-synced companies share one KPI/health model.
// Fixes vs the desktop version: networth score now actually compares networth with equity.
import { clamp } from './util.ts';

export const toNum = (v: unknown): number => {
  if (v == null || v === '') return 0;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export interface ClassicInputs {
  M: number | string; R: number | string; VC: number | string; FC: number | string;
  PUR?: number | string; INT?: number | string; TP?: number | string; INV?: number | string; OI?: number | string; NC?: number | string;
  FC_INCLUDES_INT?: boolean | string;
  BS_CASH?: number | string; BS_INV?: number | string; BS_AR?: number | string; BS_OTHER_CA?: number | string; BS_LOANS_ADV?: number | string;
  BS_AP?: number | string; BS_CLX?: number | string; BS_STB?: number | string; BS_LTB?: number | string; BS_OTHER_LIAB?: number | string; BS_EQ?: number | string;
  REALISABLE_FA?: number | string;
  AR_AGEING_AVAIL?: string; AP_AGEING_AVAIL?: string;
  AR_0_30?: number | string; AR_31_60?: number | string; AR_61_90?: number | string; AR_90P?: number | string;
  AP_0_30?: number | string; AP_31_60?: number | string; AP_61_90?: number | string; AP_90P?: number | string;
  TOP_CUST_PCT?: number | string; TOP_SUPP_PCT?: number | string;
  WC_INTENTIONAL?: string; AP_STRATEGIC?: string;
  [k: string]: unknown;
}

export interface Ageing { d0_30: number; d31_60: number; d61_90: number; d90p: number }

export function validateInputs(i: ClassicInputs): string[] {
  const errors: string[] = [];
  const nonZero: [string, string][] = [['M', 'Period'], ['R', 'Sales'], ['BS_EQ', 'Equity']];
  const miss = nonZero.filter(([k]) => i[k] == null || String(i[k]).trim() === '' || toNum(i[k]) === 0).map(([, l]) => l);
  if (miss.length) errors.push('Required (cannot be zero): ' + miss.join(', '));
  const presence: [string, string][] = [['VC', 'Variable Costs'], ['FC', 'Fixed Costs'], ['PUR', 'Purchases'], ['INT', 'Interest'], ['BS_CASH', 'Cash'], ['BS_INV', 'Inventory'], ['BS_AR', 'Receivables'], ['BS_AP', 'Payables']];
  const pm = presence.filter(([k]) => i[k] == null || String(i[k]).trim() === '').map(([, l]) => l);
  if (pm.length) errors.push('Please fill in (enter 0 if none): ' + pm.join(', '));
  if (toNum(i.M) < 1) errors.push('Period must be at least 1 month');
  if (toNum(i.R) < 0) errors.push('Sales cannot be negative');
  if (toNum(i.FC) === 0 && toNum(i.VC) === 0) errors.push('Both Fixed and Variable costs cannot be zero');
  return errors;
}

export function computeReport(inputs: ClassicInputs) {
  const M = Math.max(1, toNum(inputs.M));
  const R = toNum(inputs.R), VC = toNum(inputs.VC), FC_raw = toNum(inputs.FC);
  const PUR = toNum(inputs.PUR), INT = toNum(inputs.INT), TP = toNum(inputs.TP);
  const INV = toNum(inputs.INV), OI = toNum(inputs.OI), NC = toNum(inputs.NC);
  const fcInc = inputs.FC_INCLUDES_INT === true || inputs.FC_INCLUDES_INT === 'yes' || inputs.FC_INCLUDES_INT === 'true';
  const FCm = fcInc ? FC_raw / M : FC_raw / M + INT / M;
  const VCm = VC / M, Rm = R / M, INTm = INT / M;
  const contribution = Rm - VCm;
  const cmPct = Rm > 0 ? contribution / Rm : 0;
  const fcPct = Rm > 0 ? FCm / Rm : 0;
  const opProfit = contribution - FCm;
  const opPct = Rm > 0 ? opProfit / Rm : 0;
  const beSales = cmPct > 0 ? FCm / cmPct : 0;
  const mos = Rm - beSales;
  const mosPct = Rm > 0 ? mos / Rm : 0;
  const opTotal = opProfit * M;
  const actualPL = opTotal + INV + OI - NC;
  const tpReqSales = cmPct > 0 ? (FCm + TP / M) / cmPct : 0;

  const cash = toNum(inputs.BS_CASH), inv = toNum(inputs.BS_INV), ar = toNum(inputs.BS_AR);
  const otherCA = toNum(inputs.BS_OTHER_CA), loansAdv = toNum(inputs.BS_LOANS_ADV);
  const ap = toNum(inputs.BS_AP), clx = toNum(inputs.BS_CLX), stb = toNum(inputs.BS_STB), ltb = toNum(inputs.BS_LTB);
  const otherLiab = toNum(inputs.BS_OTHER_LIAB), eq = toNum(inputs.BS_EQ), realisableFA = toNum(inputs.REALISABLE_FA);
  const totalCurrentAssets = cash + inv + ar + otherCA + loansAdv;
  const totalLiabilities = ap + clx + stb + ltb + otherLiab;
  const totalDebt = stb + ltb;
  const wc = ar + inv - ap;
  const annualizedSales = Rm * 12;
  const wcSalesRatio = annualizedSales > 0 ? (wc / annualizedSales) * 100 : 0;
  const realNetworth = totalCurrentAssets + realisableFA - totalLiabilities;
  const deRatio = eq > 0 ? totalDebt / eq : null;
  const icr = INTm > 0 ? opProfit / INTm : null;
  const stressOutflow = FCm;
  const cashRunway = stressOutflow > 0 ? cash / stressOutflow : null;

  const ageing = (p: 'AR' | 'AP'): Ageing => ({
    d0_30: toNum(inputs[`${p}_0_30`]), d31_60: toNum(inputs[`${p}_31_60`]),
    d61_90: toNum(inputs[`${p}_61_90`]), d90p: toNum(inputs[`${p}_90P`])
  });
  const arAgeing = inputs.AR_AGEING_AVAIL === 'yes' ? ageing('AR') : null;
  const apAgeing = inputs.AP_AGEING_AVAIL === 'yes' ? ageing('AP') : null;
  const topCust = toNum(inputs.TOP_CUST_PCT) || null;
  const topSupp = toNum(inputs.TOP_SUPP_PCT) || null;

  return {
    monthly: { M, Rm, VCm, FCm, INTm, contribution, cmPct, fcPct, opProfit, opPct, beSales, mos, mosPct, tpReqSales },
    totals: { M, R, VC, FC: FCm * M, INT, PUR, TP, INV, OI, NC, opTotal, actualPL },
    bs: { cash, inv, ar, otherCA, loansAdv, totalCurrentAssets, ap, clx, stb, ltb, otherLiab, totalLiabilities, totalDebt, eq, wc, wcSalesRatio, realNetworth, realisableFA },
    health: {
      cashRunway, deRatio, icr, arAgeing, apAgeing, topCust, topSupp, stressOutflow,
      fcIncludesInterest: fcInc,
      wcIntentional: inputs.WC_INTENTIONAL === 'yes', apStrategic: inputs.AP_STRATEGIC === 'yes',
      isDebtFree: stb + ltb === 0, isInterestFree: INT === 0
    }
  };
}
export type Report = ReturnType<typeof computeReport>;

export interface Thresholds {
  cashHigh: number; cashGood: number; deHigh: number; deLow: number; icrHigh: number; icrLow: number;
  concHigh: number; concMed: number; wcSalesHigh: number; wcSalesMed: number;
}
export const DEFAULT_THRESHOLDS: Thresholds = {
  cashHigh: 3, cashGood: 6, deHigh: 1, deLow: 2, icrHigh: 1.5, icrLow: 3, concHigh: 50, concMed: 30, wcSalesHigh: 40, wcSalesMed: 25
};

export type Level = 'good' | 'medium' | 'bad' | 'neutral';
export interface Rating { level: Level; label: string }

export function rate(type: 'cashRunway' | 'deRatio' | 'icr' | 'concentration' | 'profit' | 'mos', value: number | null, thr: Thresholds = DEFAULT_THRESHOLDS, extra: { isDebtFree?: boolean; isInterestFree?: boolean } = {}): Rating {
  switch (type) {
    case 'cashRunway':
      if (value == null) return { level: 'medium', label: 'N/A' };
      return value < thr.cashHigh ? { level: 'bad', label: 'Critical' } : value < thr.cashGood ? { level: 'medium', label: 'Watch' } : { level: 'good', label: 'Healthy' };
    case 'deRatio':
      if (value == null) return extra.isDebtFree ? { level: 'good', label: 'Debt-free' } : { level: 'medium', label: 'N/A' };
      return value > thr.deLow ? { level: 'bad', label: 'High risk' } : value > thr.deHigh ? { level: 'medium', label: 'Moderate' } : { level: 'good', label: 'Low risk' };
    case 'icr':
      if (value == null) return extra.isInterestFree ? { level: 'good', label: 'No interest' } : { level: 'medium', label: 'N/A' };
      return value < thr.icrHigh ? { level: 'bad', label: 'Poor' } : value < thr.icrLow ? { level: 'medium', label: 'Adequate' } : { level: 'good', label: 'Strong' };
    case 'concentration':
      if (value == null) return { level: 'neutral', label: 'Not tracked' };
      return value > thr.concHigh ? { level: 'bad', label: 'High risk' } : value > thr.concMed ? { level: 'medium', label: 'Moderate' } : { level: 'good', label: 'Diversified' };
    case 'profit':
      if (value == null) return { level: 'medium', label: 'N/A' };
      return value < 0 ? { level: 'bad', label: 'Loss' } : value < 0.05 ? { level: 'medium', label: 'Thin' } : { level: 'good', label: 'Healthy' };
    case 'mos':
      if (value == null) return { level: 'medium', label: 'N/A' };
      return value < 0 ? { level: 'bad', label: 'Below break-even' } : value < 0.1 ? { level: 'medium', label: 'Low' } : { level: 'good', label: 'Safe' };
  }
}

export interface Score {
  total: number; max: 1000; band: string; bandKey: 'elite' | 'strong' | 'improve' | 'atrisk' | 'critical';
  scores: { liquidity: number; discipline: number; structure: number; concentration: number; networth: number };
}

export function computeScore(report: Report): Score {
  const { health: h, bs } = report;
  const cr = h.cashRunway;
  let liq = 0;
  if (cr == null) liq = 60;
  else if (cr >= 6) liq = 250;
  else if (cr >= 3) liq = 180 + ((cr - 3) / 3) * 70;
  else if (cr >= 1) liq = 100 + ((cr - 1) / 2) * 80;
  else if (cr > 0) liq = cr * 100;
  if (bs.wcSalesRatio > 0 && bs.wcSalesRatio < 25) liq = Math.min(250, liq + 20);
  else if (bs.wcSalesRatio > 50) liq = Math.max(0, liq - 30);

  let disc = 100;
  const ar = h.arAgeing, ap = h.apAgeing;
  if (ar) {
    const t = ar.d0_30 + ar.d31_60 + ar.d61_90 + ar.d90p;
    if (t > 0) { const p = ar.d90p / t; disc += p < 0.05 ? 50 : p < 0.1 ? 30 : p < 0.2 ? 10 : -30; }
  } else disc -= 20;
  if (ap) {
    const t = ap.d0_30 + ap.d31_60 + ap.d61_90 + ap.d90p;
    if (t > 0) { const p = ap.d90p / t; disc += p < 0.1 ? 30 : p < 0.2 ? 15 : -10; }
  } else disc -= 10;

  let st = 0;
  if (h.isDebtFree) st = 180;
  else if (h.deRatio != null) st = h.deRatio <= 0.5 ? 160 : h.deRatio <= 1 ? 130 : h.deRatio <= 2 ? 90 : h.deRatio <= 3 ? 60 : h.deRatio <= 5 ? 30 : 10;
  else st = 80;
  if (h.icr != null) st += h.icr >= 5 ? 40 : h.icr >= 3 ? 25 : h.icr >= 1.5 ? 10 : -10;
  else if (h.isInterestFree) st += 20;

  let conc = 75;
  if (h.topCust != null) conc += h.topCust <= 20 ? 40 : h.topCust <= 30 ? 25 : h.topCust <= 50 ? 0 : -25;
  if (h.topSupp != null) conc += h.topSupp <= 25 ? 25 : h.topSupp <= 40 ? 10 : -10;

  let nw = 0;
  if (bs.realNetworth > 0) {
    nw = 80;
    if (bs.eq > 0) {
      const g = ((bs.realNetworth - bs.eq) / bs.eq) * 100;
      nw = g > 50 ? 200 : g > 25 ? 160 : g > 0 ? 120 : g > -10 ? 80 : 40;
    }
  } else nw = 10;

  const scores = {
    liquidity: Math.round(clamp(liq, 0, 250)), discipline: Math.round(clamp(disc, 0, 200)),
    structure: Math.round(clamp(st, 0, 200)), concentration: Math.round(clamp(conc, 0, 150)), networth: Math.round(clamp(nw, 0, 200))
  };
  const total = scores.liquidity + scores.discipline + scores.structure + scores.concentration + scores.networth;
  const [band, bandKey] = total >= 800 ? ['Elite operations', 'elite'] : total >= 650 ? ['Strong operations', 'strong'] : total >= 450 ? ['Needs improvement', 'improve'] : total >= 250 ? ['At risk', 'atrisk'] : ['Critical', 'critical'];
  return { total, max: 1000, band, bandKey: bandKey as Score['bandKey'], scores };
}

export function wcCycle(report: Report, purchasesInPeriod?: number) {
  const { monthly: m, totals: t, bs } = report;
  const days = t.M * 30;
  const sales = m.Rm * t.M, cogs = m.VCm * t.M;
  const purch = (purchasesInPeriod ?? t.PUR) > 0 ? (purchasesInPeriod ?? t.PUR) : cogs;
  const dso = sales > 0 ? (bs.ar / sales) * days : 0;
  const dio = cogs > 0 ? (bs.inv / cogs) * days : 0;
  const dpo = purch > 0 ? (bs.ap / purch) * days : 0;
  const ccc = dso + dio - dpo;
  const dailySales = sales / days;
  const rateOfDebt = bs.totalDebt > 0 && m.INTm > 0 ? (m.INTm * 12) / bs.totalDebt : 0.12;
  const locked = ccc * dailySales;
  return {
    dso: Math.round(dso), dio: Math.round(dio), dpo: Math.round(dpo), ccc: Math.round(ccc),
    cashLocked: Math.round(locked), financingCostPerMonth: Math.round((Math.max(0, locked) * rateOfDebt) / 12), debtRate: rateOfDebt,
    cashFreed: { dso5: Math.round(dailySales * 5), dso10: Math.round(dailySales * 10), dio5: Math.round((cogs / days) * 5), dpo5: Math.round((purch / days) * 5) },
    dailySales: Math.round(dailySales)
  };
}

export function breakEvenDays(report: Report) {
  const m = report.monthly;
  if (m.Rm <= 0 || m.beSales <= 0) return null;
  const ratio = Math.min(1.5, m.beSales / m.Rm);
  const beDays = Math.min(30, Math.round(ratio * 30));
  return { beDays, profitDays: Math.max(0, 30 - beDays), freedomDay: Math.min(31, beDays + 1), isLoss: m.opProfit <= 0, dailySales: Math.round(m.Rm / 30), dailyProfit: Math.round(m.opProfit / 30) };
}
