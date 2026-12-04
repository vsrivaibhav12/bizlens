import { clamp, fmtInr, mean, normal, percentile, rng, std, sum } from './util.ts';
import type { Report } from './classic.ts';
import type { OwnerModel } from './owner.ts';

/** Run-rate baseline used by every simulation. All values monthly except balances. */
export interface SimBase {
  Rm: number; vcRatio: number; FCm: number; depreciationM: number; interestM: number;
  cash: number; ar: number; inv: number; ap: number; debt: number; equity: number;
  dso: number; dio: number; dpo: number; debtRate: number;
  /** other income per month and the effective tax rate on profit before tax (owner model) */
  otherIncomeM?: number; taxRate?: number;
  /** existing scheduled loan principal repayment per month */
  principalPerMonth?: number;
}

/** Baseline built from the owner model, so every simulation starts from the same numbers the owner sees on Home. */
export function baseFromOwner(report: Report, o: OwnerModel, principalPerMonth = 0): SimBase {
  const b = baseFromReport(report);
  const m = Math.max(1, o.months);
  return {
    ...b, Rm: o.perMonth.sales, vcRatio: o.sales > 0 ? o.variable / o.sales : b.vcRatio,
    FCm: (o.fixed - o.interest - o.nonCash) / m, depreciationM: o.nonCash / m, interestM: o.interest / m,
    debtRate: b.debt > 0 ? (o.interest / m * 12) / b.debt : b.debtRate,
    otherIncomeM: o.otherIncome / m, taxRate: o.profitBeforeTax > 0 ? o.tax / o.profitBeforeTax : 0,
    principalPerMonth
  };
}

export function baseFromReport(report: Report, dep = 0): SimBase {
  const { monthly: m, bs } = report;
  const days = report.totals.M * 30;
  const sales = m.Rm * report.totals.M, cogs = m.VCm * report.totals.M;
  const purchases = report.totals.PUR > 0 ? report.totals.PUR : cogs;
  const fixedExInterest = m.FCm - m.INTm;
  return {
    Rm: m.Rm, vcRatio: m.Rm > 0 ? m.VCm / m.Rm : 0.7, FCm: fixedExInterest, depreciationM: dep / report.totals.M, interestM: m.INTm,
    cash: bs.cash, ar: bs.ar, inv: bs.inv, ap: bs.ap, debt: bs.totalDebt, equity: bs.eq,
    dso: sales > 0 ? (bs.ar / sales) * days : 30, dio: cogs > 0 ? (bs.inv / cogs) * days : 30, dpo: purchases > 0 ? (bs.ap / purchases) * days : 30,
    debtRate: bs.totalDebt > 0 && m.INTm > 0 ? (m.INTm * 12) / bs.totalDebt : 0.12
  };
}

export type Decision =
  | { type: 'hire'; count: number; costPerMonth: number; startMonth: number; salesLiftPct?: number }
  | { type: 'loan'; amount: number; ratePct: number; tenureMonths: number; startMonth: number; purpose: 'cash' | 'capex'; revenueLiftPct?: number }
  | { type: 'earlyDiscount'; discountPct: number; uptakePct: number; daysAccelerated: number; startMonth: number }
  | { type: 'price'; pricePct: number; volumeLossPct: number; startMonth: number }
  | { type: 'loseCustomer'; sharePct: number; startMonth: number }
  | { type: 'capex'; amount: number; lifeMonths: number; startMonth: number; revenueLiftPct?: number }
  | { type: 'costCut'; pct: number; on: 'fixed' | 'variable'; startMonth: number }
  | { type: 'growth'; salesPct: number; startMonth: number }
  | { type: 'supplierCost'; pct: number; startMonth: number }                 // % change in what you pay suppliers (+ = dearer)
  | { type: 'mix'; marginPts: number; startMonth: number }                    // product-mix shift: points added to contribution margin
  | { type: 'stockCut'; amount: number; months: number; startMonth: number }   // cash released by holding less stock
  | { type: 'repay'; amount: number; startMonth: number };                    // pay down debt from cash

export interface Projection {
  months: number[];
  sales: number[]; variable: number[]; fixed: number[]; interest: number[]; depreciation: number[]; profit: number[];
  ar: number[]; inv: number[]; ap: number[]; cash: number[]; debt: number[]; principal: number[]; ebitda: number[]; tax: number[]; capex: number[];
}

const emi = (P: number, annualRate: number, n: number) => { const r = annualRate / 12; return r > 0 ? (P * r) / (1 - (1 + r) ** -n) : P / n; };

export function project(base: SimBase, decisions: Decision[], horizon = 12, shock?: { level: number[]; vc: number[] }): Projection {
  const out: Projection = { months: [], sales: [], variable: [], fixed: [], interest: [], depreciation: [], profit: [], ar: [], inv: [], ap: [], cash: [], debt: [], principal: [], ebitda: [], tax: [], capex: [] };
  let cash = base.cash, ar = base.ar, inv = base.inv, ap = base.ap, debt = base.debt;
  const loans = decisions.filter((d): d is Extract<Decision, { type: 'loan' }> => d.type === 'loan');
  const loanBal = loans.map(() => 0);
  for (let t = 1; t <= horizon; t++) {
    let volume = shock?.level[t - 1] ?? 1, price = 1, fixed = base.FCm, vcRatio = clamp(base.vcRatio + (shock?.vc[t - 1] ?? 0), 0.05, 1.5), dso = base.dso, dep = base.depreciationM, extraInterest = 0, discountCost = 0, capexOut = 0, drawIn = 0, principal = 0;
    let revenueLift = 0, stockRelease = 0, repayNow = 0;
    const basePrincipal = Math.min(base.principalPerMonth ?? 0, Math.max(0, debt));
    principal = basePrincipal;
    for (const d of decisions) {
      if (t < d.startMonth) continue;
      switch (d.type) {
        case 'hire': fixed += d.count * d.costPerMonth; revenueLift += d.salesLiftPct ?? 0; break;
        case 'price': price *= 1 + d.pricePct / 100; volume *= 1 - d.volumeLossPct / 100; break;
        case 'loseCustomer': volume *= 1 - d.sharePct / 100; break;
        case 'growth': volume *= 1 + d.salesPct / 100; break;
        case 'costCut': if (d.on === 'fixed') fixed *= 1 - d.pct / 100; else vcRatio *= 1 - d.pct / 100; break;
        case 'earlyDiscount': dso = Math.max(0, dso - (d.uptakePct / 100) * d.daysAccelerated); discountCost += d.discountPct / 100 * (d.uptakePct / 100); break;
        case 'capex': if (t === d.startMonth) { capexOut += d.amount; } dep += d.amount / d.lifeMonths; revenueLift += d.revenueLiftPct ?? 0; break;
        case 'supplierCost': vcRatio *= 1 + d.pct / 100; break;
        case 'mix': vcRatio = Math.max(0, vcRatio - d.marginPts / 100); break;
        case 'stockCut': stockRelease += d.amount * Math.min(1, (t - d.startMonth + 1) / Math.max(1, d.months)); break;
        case 'repay': if (t === d.startMonth) repayNow += d.amount; break;
        case 'loan': break;
      }
    }
    loans.forEach((l, i) => {
      if (t === l.startMonth) { loanBal[i] = l.amount; drawIn += l.amount; if (l.purpose === 'capex') capexOut += l.amount; }
    });
    const totalLoanBal = sum(loanBal);
    loans.forEach((l, i) => {
      if (t >= l.startMonth && loanBal[i] > 0) {
        const pay = emi(l.amount, l.ratePct / 100, l.tenureMonths);
        const intr = loanBal[i] * (l.ratePct / 100 / 12);
        const prin = Math.min(loanBal[i], pay - intr);
        extraInterest += intr; principal += prin; loanBal[i] -= prin;
        if (l.purpose === 'capex') revenueLift += (l.revenueLiftPct ?? 0) / Math.max(1, loans.length);
      }
    });
    const sales = base.Rm * volume * price * (1 + revenueLift / 100) * (1 - discountCost);
    const variable = base.Rm * volume * (1 + revenueLift / 100) * vcRatio;
    const interest = Math.max(0, debt - totalLoanBal) * (base.debtRate / 12) + extraInterest;
    const otherInc = base.otherIncomeM ?? 0;
    const pbt = sales - variable - fixed - dep - interest + otherInc;
    const tax = pbt > 0 ? pbt * (base.taxRate ?? 0) : 0;
    const profit = pbt - tax;
    const repay = Math.min(Math.max(0, debt + drawIn - principal), repayNow); principal += repay;
    const ebitda = sales - variable - fixed;
    const arNew = sales * (dso / 30), invNew = Math.max(0, variable * (base.dio / 30) - stockRelease), apNew = variable * (base.dpo / 30);
    const dWC = arNew - ar + (invNew - inv) - (apNew - ap);
    cash += profit + dep - dWC - capexOut + drawIn - principal;
    ar = arNew; inv = invNew; ap = apNew;
    debt += drawIn - principal;
    out.months.push(t); out.sales.push(sales); out.variable.push(variable); out.fixed.push(fixed); out.interest.push(interest); out.depreciation.push(dep); out.profit.push(profit);
    out.ar.push(ar); out.inv.push(inv); out.ap.push(ap); out.cash.push(cash); out.debt.push(debt); out.principal.push(principal); out.ebitda.push(ebitda); out.tax.push(tax); out.capex.push(capexOut);
  }
  return out;
}

export interface SimResult {
  baseline: Projection; scenario: Projection;
  summary: {
    profit12: { baseline: number; scenario: number; delta: number };
    cashEnd: { baseline: number; scenario: number; delta: number };
    minCash: { baseline: number; scenario: number; month: number };
    debtEnd: { baseline: number; scenario: number };
    dscr: { baseline: number | null; scenario: number | null };
    breakEvenMonth: number | null;
  };
  verdict: string; notes: string[];
}

export function simulate(base: SimBase, decisions: Decision[], horizon = 12): SimResult {
  const b = project(base, [], horizon), s = project(base, decisions, horizon);
  // loan payment cover = (profit + interest + non-cash) ÷ (interest + principal), the same definition as the owner model
  const dscr = (p: Projection) => { const o = sum(p.interest) + sum(p.principal); return o > 0 ? (sum(p.profit) + sum(p.interest) + sum(p.depreciation)) / o : null; };
  const minOf = (a: number[]) => a.reduce((m, v) => Math.min(m, v), Infinity);
  const profit12 = { baseline: sum(b.profit), scenario: sum(s.profit), delta: sum(s.profit) - sum(b.profit) };
  const minScenario = minOf(s.cash);
  const result: SimResult = {
    baseline: b, scenario: s,
    summary: {
      profit12, cashEnd: { baseline: b.cash[horizon - 1], scenario: s.cash[horizon - 1], delta: s.cash[horizon - 1] - b.cash[horizon - 1] },
      minCash: { baseline: minOf(b.cash), scenario: minScenario, month: s.cash.indexOf(minScenario) + 1 },
      debtEnd: { baseline: b.debt[horizon - 1], scenario: s.debt[horizon - 1] }, dscr: { baseline: dscr(b), scenario: dscr(s) },
      breakEvenMonth: (() => { let cum = 0; for (let i = 0; i < horizon; i++) { cum += s.profit[i] - b.profit[i]; if (cum >= 0 && i > 0 && s.profit[i] - b.profit[i] >= 0 && decisions.length) return i + 1; } return null; })()
    },
    verdict: '', notes: ['Tax follows your current effective rate on profit before tax.', 'Working capital follows current DSO/DIO/DPO; sales changes scale receivables, stock and payables proportionally.']
  };
  const worse = minScenario < 0 && minOf(b.cash) >= 0;
  result.verdict = decisions.length === 0 ? 'No decisions applied — this is the run-rate baseline.'
    : `Over 12 months profit changes by ${fmtInr(profit12.delta)} and closing cash by ${fmtInr(result.summary.cashEnd.delta)}.` + (worse ? ` Warning: cash dips to ${fmtInr(minScenario)} in month ${result.summary.minCash.month}.` : minScenario < 0 ? ` Cash is negative in month ${result.summary.minCash.month}.` : '');
  return result;
}

/* ───────────── stress test ───────────── */

export interface StressResult {
  runs: number;
  profit: { p5: number; p25: number; p50: number; p75: number; p95: number; mean: number };
  probLoss: number; probCashNegative: number;
  worstMinCash: number; medianMinCash: number;
  histogram: { lo: number; hi: number; count: number }[];
  volatility: { salesMonthly: number; vcRatioMonthly: number };
}

/** Monte Carlo using the business's own observed month-to-month volatility, not user-guessed ranges. */
export function stressTest(base: SimBase, history: { sales: number[]; vcRatio?: number[] }, opts: { runs?: number; seed?: number; shock?: number; decisions?: Decision[] } = {}): StressResult {
  const runs = opts.runs ?? 2000, r = rng(opts.seed ?? 42), shock = opts.shock ?? 1;
  const s = history.sales.filter((x) => x > 0);
  const changes = s.slice(1).map((v, i) => Math.log(v / s[i]));
  const sigma = changes.length >= 3 ? std(changes) * shock : 0.1 * shock;
  const vcSigma = history.vcRatio && history.vcRatio.length >= 3 ? std(history.vcRatio) * shock : 0.02 * shock;
  const profits: number[] = [], mins: number[] = [];
  let loss = 0, neg = 0;
  for (let i = 0; i < runs; i++) {
    // the same projection engine as the main simulator, so every decision applies identically; only the sales level and cost ratio are shocked
    let level = 1;
    const levels: number[] = [], vcs: number[] = [];
    for (let t = 1; t <= 12; t++) {
      level *= Math.exp(sigma * normal(r) - (sigma * sigma) / 2);
      levels.push(level); vcs.push(vcSigma * normal(r));
    }
    const path = project(base, opts.decisions ?? [], 12, { level: levels, vc: vcs });
    const total = sum(path.profit), minCash = Math.min(...path.cash);
    profits.push(total); mins.push(minCash);
    if (total < 0) loss++; if (minCash < 0) neg++;
  }
  profits.sort((a, b) => a - b); mins.sort((a, b) => a - b);
  const lo = profits[0], hi = profits[profits.length - 1], bins = 16, w = (hi - lo) / bins || 1;
  const histogram = Array.from({ length: bins }, (_, i) => ({ lo: lo + i * w, hi: lo + (i + 1) * w, count: 0 }));
  for (const p of profits) histogram[Math.min(bins - 1, Math.floor((p - lo) / w))].count++;
  return {
    runs, profit: { p5: percentile(profits, 5), p25: percentile(profits, 25), p50: percentile(profits, 50), p75: percentile(profits, 75), p95: percentile(profits, 95), mean: mean(profits) },
    probLoss: loss / runs, probCashNegative: neg / runs, worstMinCash: mins[0], medianMinCash: percentile(mins, 50), histogram,
    volatility: { salesMonthly: sigma, vcRatioMonthly: vcSigma }
  };
}

/* ───────────── goal planner ───────────── */

export interface GoalPlan {
  currentAnnualProfit: number; target: number; gap: number;
  levers: { key: string; label: string; neededPct: number; achievablePct: number; rating: 'achievable' | 'stretch' | 'unrealistic'; profitAtNeeded: number }[];
  plan: { feasible: boolean; allocation: { label: string; pct: number; profit: number }[]; shortfall: number } | null;
  message: string;
}

export function planGoal(base: SimBase, targetAnnualProfit: number, history: { maxYoYGrowth?: number } = {}): GoalPlan {
  const annualSales = base.Rm * 12, annualVar = annualSales * base.vcRatio, annualFixed = base.FCm * 12;
  const keep = 1 - (base.taxRate ?? 0);
  const pbt = annualSales - annualVar - annualFixed - base.depreciationM * 12 - base.interestM * 12 + (base.otherIncomeM ?? 0) * 12;
  const current = pbt > 0 ? pbt * keep : pbt;
  const gap = targetAnnualProfit - current;
  const cm = 1 - base.vcRatio;
  const caps = { growth: Math.max(0.1, Math.min(0.5, history.maxYoYGrowth ?? 0.15)), price: 0.04, variable: 0.04, fixed: 0.08 };
  const effect = { growth: (p: number) => annualSales * p * cm * keep, price: (p: number) => annualSales * p * keep, variable: (p: number) => annualVar * p * keep, fixed: (p: number) => annualFixed * p * keep };
  const need = (k: keyof typeof effect) => { const unit = effect[k](1); return unit > 0 ? gap / unit : Infinity; };
  const labels = { growth: 'Grow sales volume', price: 'Raise prices (volume held)', variable: 'Cut variable costs', fixed: 'Cut fixed costs' };
  const levers = (Object.keys(effect) as (keyof typeof effect)[]).map((k) => {
    const n = gap <= 0 ? 0 : need(k);
    const rating: GoalPlan['levers'][number]['rating'] = n <= caps[k] ? 'achievable' : n <= caps[k] * 2 ? 'stretch' : 'unrealistic';
    return { key: k, label: labels[k], neededPct: n, achievablePct: caps[k], rating, profitAtNeeded: effect[k](Math.min(n, 5)) };
  });
  let plan: GoalPlan['plan'] = null;
  if (gap > 0) {
    const capacity = sum((Object.keys(effect) as (keyof typeof effect)[]).map((k) => effect[k](caps[k])));
    const share = Math.min(1, gap / (capacity || 1));
    plan = {
      feasible: capacity >= gap, shortfall: Math.max(0, gap - capacity),
      allocation: (Object.keys(effect) as (keyof typeof effect)[]).map((k) => ({ label: labels[k], pct: caps[k] * share, profit: effect[k](caps[k] * share) }))
    };
  }
  const message = gap <= 0 ? `Run-rate profit of ${fmtInr(current)} already meets the ${fmtInr(targetAnnualProfit)} target.`
    : plan?.feasible ? `To add ${fmtInr(gap)} a year, no single lever is easy, but combining all four within historically realistic limits gets there.`
      : `Even using every lever at its realistic limit leaves ${fmtInr(plan?.shortfall ?? gap)} uncovered — the target needs a structural change (new product/market or capacity).`;
  return { currentAnnualProfit: current, target: targetAnnualProfit, gap, levers, plan, message };
}
