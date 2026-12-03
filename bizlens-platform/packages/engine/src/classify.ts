import { BooksIndex } from './books.ts';
import type { ClassOverride, CostClass, CostTag } from './types.ts';
import { correlation, mean, ols, std } from './util.ts';
import { monthlyPL } from './pl.ts';

export interface Classification {
  ledger: string;
  kind: string;
  cls: CostClass;
  /** share of this ledger that varies with sales (1 variable, 0 fixed, in-between for semi) */
  varShare: number;
  confidence: number; // 0..1
  reason: string;
  source: 'auto' | 'manual';
  /** owner-model view: primary bucket (semi counts as variable with a varShare) and special tags */
  bucket: 'variable' | 'fixed';
  tags: CostTag[];
  total: number; // spend in the period
  slope?: number; intercept?: number; corr?: number;
}

const FIXED_NAMES = /rent|salar|insurance|audit|professional|legal|consult|software|subscription|telephone|internet|license|licence|retainer|stipend|lease|amc|security|housekeeping|membership/i;
const VAR_NAMES = /freight|carriage|packing|packaging|commission|brokerage|discount allowed|courier|transport|delivery|fuel|loading|unloading|wastage|raw material|consumable|royalt/i;
const INTEREST = /interest.*(paid|expense|on)|^interest\b|finance charge|bank interest|loan interest|\bint\.?\s+on/i;
const DEPREC = /depreciation|amortis|amortiz/i;
const TAX = /(income|corporate|current|deferred)\s*tax|tax expense|provision for (income )?tax|tax provision/i;
const NONOP = /interest (received|income)|dividend|profit on sale|discount received/i;

/**
 * Classify every expense ledger as variable / fixed / semi using monthly behaviour against sales,
 * falling back to name priors when there is too little history.
 */
export function classifyCosts(ix: BooksIndex, from: string, to: string, overrides: ClassOverride[] = []): Classification[] {
  const m = monthlyPL(ix, from, to);
  const ov = new Map(overrides.map((o) => [o.ledger, o]));
  const out: Classification[] = [];
  type Draft = Omit<Classification, 'bucket' | 'tags'>;
  const draft = out as unknown as Draft[];
  const nMonths = m.months.length;
  for (const ledger of ix.ledgersOfKind('purchase', 'direct_exp', 'indirect_exp')) {
    const series = m.byLedger[ledger] ?? m.months.map(() => 0);
    const total = series.reduce((t, x) => t + x, 0);
    if (Math.abs(total) < 0.5) continue;
    const kind = ix.kindOf(ledger);
    const manual = ov.get(ledger);
    if (manual) {
      draft.push({ ledger, kind, cls: manual.cls, varShare: manual.cls === 'variable' ? 1 : manual.cls === 'semi' ? (manual.varShare ?? 0.5) : 0, confidence: 1, reason: 'Confirmed manually', source: 'manual', total });
      continue;
    }
    if (INTEREST.test(ledger) && !NONOP.test(ledger)) { draft.push({ ledger, kind, cls: 'interest', varShare: 0, confidence: 0.9, reason: 'Name indicates interest cost', source: 'auto', total }); continue; }
    if (DEPREC.test(ledger)) { draft.push({ ledger, kind, cls: 'depreciation', varShare: 0, confidence: 0.95, reason: 'Non-cash depreciation / amortisation', source: 'auto', total }); continue; }

    const prior: CostClass = kind === 'purchase' ? 'variable' : FIXED_NAMES.test(ledger) ? 'fixed' : VAR_NAMES.test(ledger) ? 'variable' : kind === 'direct_exp' ? 'variable' : 'fixed';
    let cls: CostClass = prior, varShare = prior === 'variable' ? 1 : 0, confidence = 0.55, reason = 'Based on ledger name/group (not enough monthly history to test)';
    let slope: number | undefined, intercept: number | undefined, corr: number | undefined;

    const active = m.months.map((_, i) => i).filter((i) => m.sales[i] > 0);
    if (active.length >= 6) {
      const x = active.map((i) => m.sales[i]), y = active.map((i) => series[i]);
      corr = correlation(x, y);
      const fit = ols(x, y);
      slope = fit.b; intercept = fit.a;
      const avg = mean(y);
      const cv = avg > 0 ? std(y) / avg : 0;
      const conf = Math.min(1, 0.45 + active.length / 24 + Math.abs(corr) * 0.25);
      if (kind === 'purchase') {
        cls = 'variable'; varShare = 1; confidence = Math.min(1, conf + 0.1); reason = 'Purchases of goods scale with activity';
      } else if (corr >= 0.6 && slope > 0 && fit.r2 >= 0.35) {
        const varPart = Math.min(1, Math.max(0, (slope * mean(x)) / (avg || 1)));
        if (varPart > 0.8) { cls = 'variable'; varShare = 1; }
        else { cls = 'semi'; varShare = varPart; }
        confidence = conf; reason = `Moves with sales (correlation ${corr.toFixed(2)}, ≈${Math.round(varPart * 100)}% variable)`;
      } else if (Math.abs(corr) < 0.35 && cv < 0.45) {
        cls = 'fixed'; varShare = 0; confidence = conf; reason = `Stable month to month (variation ${Math.round(cv * 100)}%), unrelated to sales`;
      } else if (prior === 'variable' && corr >= 0.35) {
        cls = 'variable'; varShare = 1; confidence = conf * 0.8; reason = `Name suggests variable and sales correlation is ${corr.toFixed(2)}`;
      } else {
        cls = prior; varShare = prior === 'variable' ? 1 : 0; confidence = conf * 0.6; reason = 'Mixed signals — name-based default, please confirm';
      }
    }
    draft.push({ ledger, kind, cls, varShare, confidence, reason, source: 'auto', total, slope, intercept, corr });
  }
  void nMonths;
  const ovTags = new Map(overrides.filter((o) => o.tags).map((o) => [o.ledger, o.tags!]));
  for (const c of out) {
    const set = new Set<CostTag>(ovTags.get(c.ledger) ?? []);
    if (!ovTags.has(c.ledger)) {
      if (c.cls === 'interest') set.add('interest');
      if (c.cls === 'depreciation') set.add('noncash');
      if (c.cls === 'ignore') set.add('ignore');
      if (c.kind !== 'purchase' && TAX.test(c.ledger)) set.add('tax');
      if (c.source === 'auto' && INTEREST.test(c.ledger) && !NONOP.test(c.ledger)) set.add('interest');
      if (c.source === 'auto' && DEPREC.test(c.ledger)) set.add('noncash');
    }
    c.tags = [...set];
    c.bucket = c.cls === 'variable' || c.cls === 'semi' ? 'variable' : 'fixed';
  }
  return out.sort((a, b) => b.total - a.total);
}

export interface CostSplit {
  variable: number; fixed: number; interest: number; depreciation: number;
  byLedger: { ledger: string; variable: number; fixed: number; cls: CostClass }[];
}

/** Apply a classification to a period's expense amounts. */
export function splitCosts(cls: Classification[], ix: BooksIndex, from: string, to: string): CostSplit {
  let variable = 0, fixed = 0, interest = 0, depreciation = 0;
  const byLedger: CostSplit['byLedger'] = [];
  for (const c of cls) {
    const amt = ix.movement(c.ledger, from, to);
    if (c.cls === 'ignore') continue;
    if (c.cls === 'interest') { interest += amt; byLedger.push({ ledger: c.ledger, variable: 0, fixed: amt, cls: c.cls }); continue; }
    if (c.cls === 'depreciation') { depreciation += amt; byLedger.push({ ledger: c.ledger, variable: 0, fixed: amt, cls: c.cls }); continue; }
    const v = amt * c.varShare, f = amt - v;
    variable += v; fixed += f;
    byLedger.push({ ledger: c.ledger, variable: v, fixed: f, cls: c.cls });
  }
  return { variable, fixed, interest, depreciation, byLedger };
}
