import { describe, expect, it } from 'vitest';
import { analyseManual, analyseTally, buildHome, explainManual, explainTally, figureValue, fmtInr, manualHome, type PageKey, type PageStory } from '../src/index.ts';
import { makeBooks } from './fixtures.ts';

const books = makeBooks({ months: 14 });
const { ix, bundle } = analyseTally(books);
const story = explainTally(ix, bundle);
const KEYS: PageKey[] = ['home', 'costs', 'customers', 'products', 'cash', 'decisions'];
const allLines = (s: PageStory) => [s.answer, ...s.meaning];
const allText = (s: PageStory) => [s.question, ...allLines(s).map((l) => l.text), ...s.actions.map((a) => a.text), ...s.caveats].join(' ');

describe('story: shared rules', () => {
  it('has all six pages with the agreed questions', () => {
    expect(KEYS.map((k) => story[k].question)).toEqual(['How am I doing?', 'Where does money go?', 'Who pays me?', 'What sells?', 'Will cash run short?', 'What if I…?']);
  });
  it('figures match the bundle', () => {
    for (const k of KEYS) for (const l of allLines(story[k])) for (const f of l.figures) {
      const v = figureValue(f.key, bundle);
      expect(v, `${k}:${f.key}`).not.toBeNull();
      expect(f.value, `${k}:${f.key}`).toBeCloseTo(v!, 6);
    }
  });
  it('every listed figure really appears in its sentence', () => {
    const shown = (v: number) => [fmtInr(v), fmtInr(Math.abs(v)), `${Math.round(v * 100)}%`, `${Math.round(Math.abs(v) * 100)}%`, `${Math.round(v)}`, `${Math.round(Math.abs(v))}`, v.toFixed(2), `${Math.abs(v).toFixed(1)}`];
    const missing: string[] = [];
    for (const k of KEYS) for (const l of allLines(story[k])) for (const f of l.figures)
      if (!shown(f.value).some((t) => l.text.includes(t))) missing.push(`${k}:${f.key} (${f.value}) not in "${l.text}"`);
    expect(missing).toEqual([]);
  });
  it('customer and product sentences that quote a number list it as a figure', () => {
    const bare: string[] = [];
    for (const k of ['customers', 'products'] as PageKey[]) for (const l of allLines(story[k])) if (/\d/.test(l.text) && !l.figures.length) bare.push(`${k}: ${l.text}`);
    expect(bare).toEqual([]);
  });
  it('never claims a cause and never uses an em dash', () => {
    for (const k of KEYS) { expect(allText(story[k])).not.toMatch(/because|due to|caused/i); expect(allText(story[k])).not.toContain('—'); }
  });
});

describe('story: home', () => {
  it('actions mirror attention and link to a page', () => {
    const att = buildHome(ix, bundle).attention;
    expect(story.home.actions.length).toBe(att.length);
    expect(story.home.actions.every((a) => !!a.page)).toBe(true);
  });
  it('answer states sales and profit a month', () => {
    expect(story.home.answer.figures.map((f) => f.key)).toEqual(['salesPerMonth', 'profitPerMonth']);
  });
});

describe('story: costs', () => {
  it('pie adds up to the owner ₹100 view when profitable', () => {
    const s = story.costs;
    expect(bundle.owner.profit).toBeGreaterThan(0);
    expect(s.pie!.title).toBe('Each ₹100 of sales');
    expect(s.pie!.slices.every((x) => x.value >= 0)).toBe(true);
    expect(s.pie!.slices.map((x) => x.kind).every((k) => ['variable', 'fixed', 'tax', 'profit'].includes(k))).toBe(true);
    expect(s.pie!.slices.reduce((t, x) => t + x.value, 0)).toBeCloseTo(100 + bundle.owner.per100.otherIncome, 6);
  });
  it('splits total costs and states the loss when costs exceed sales', () => {
    const lossy = analyseTally(makeBooks({ months: 14, rentMultiplier: 15 }));
    expect(lossy.bundle.owner.profit).toBeLessThan(0);
    const s = explainTally(lossy.ix, lossy.bundle).costs;
    expect(s.pie!.title).toBe('How costs split');
    expect(s.pie!.slices.some((x) => x.kind === 'profit')).toBe(false);
    expect(s.pie!.slices.every((x) => x.value >= 0)).toBe(true);
    expect(s.pie!.slices.reduce((t, x) => t + x.value, 0)).toBeCloseTo(100, 6);
    expect(s.answer.text).toMatch(/^Costs are ₹[\d.,]+[A-Za-z]* for every ₹100 of sales/);
    expect(s.answer.tone).toBe('bad');
  });
  it('loss answer names tax and its rounded parts add up to the total', () => {
    const lossy = analyseTally(makeBooks({ months: 14, rentMultiplier: 15 }));
    const per100 = { ...lossy.bundle.owner.per100, variable: 70.4, fixed: 40.4, tax: 2.4 };
    const s = explainTally(lossy.ix, { ...lossy.bundle, owner: { ...lossy.bundle.owner, per100 } }).costs;
    const nums = [...s.answer.text.matchAll(/₹(\d+)/g)].map((m) => Number(m[1])).filter((n) => n !== 100);
    expect(s.answer.text).toMatch(/tax/);
    expect(nums[0]).toBe(113);
    expect(nums.slice(1).reduce((t, x) => t + x, 0)).toBe(113);
  });
  it('actions carry an impact and a basis, biggest first', () => {
    const a = story.costs.actions;
    expect(a.length).toBeGreaterThan(0);
    for (const x of a) { expect(x.basis.length).toBeGreaterThan(0); if (x.impactPerYear != null) expect(x.impactPerYear).toBeGreaterThanOrEqual(0); }
    const imp = a.map((x) => x.impactPerYear ?? -1);
    expect([...imp].sort((p, q) => q - p)).toEqual(imp);
  });
  it('names the largest fixed cost', () => {
    const top = [...bundle.owner.lines].filter((l) => l.fixed > 0).sort((p, q) => q.fixed - p.fixed)[0];
    expect(story.costs.meaning.map((l) => l.text).join(' ')).toContain(top.ledger);
  });
});

describe('story: customers', () => {
  it('pie shows the top 5 customers plus everyone else, adding to 100', () => {
    const p = story.customers.pie!;
    expect(p.title).toBe('Share of sales');
    expect(p.slices.length).toBeLessThanOrEqual(6);
    expect(p.slices.reduce((t, x) => t + x.value, 0)).toBeCloseTo(100, 6);
    expect(p.slices[0].label).toBe(bundle.customers.rows[0].name);
    expect(p.slices[0].value).toBeCloseTo(bundle.customers.rows[0].shareOfSales * 100, 6);
  });
  it('overdue customers become actions priced at their credit cost, without collections wording', () => {
    const od = [...bundle.customers.rows].filter((r) => r.overdue > 0).sort((a, b) => b.overdue - a.overdue).slice(0, 3);
    expect(od.length).toBeGreaterThan(0);
    for (const r of od) {
      const a = story.customers.actions.find((x) => x.text.includes(r.name));
      expect(a, r.name).toBeDefined();
      expect(a!.impactPerYear).toBe(r.creditCost > 0 ? r.creditCost : null);
    }
    expect(story.customers.actions.map((a) => a.text).join(' ')).not.toMatch(/chase|remind|\bcall\b|follow up/i);
  });
  it('does not price customer concentration as a saving', () => {
    const a = story.customers.actions.find((x) => /concentration/i.test(x.text));
    expect(a).toBeDefined();
    expect(a!.impactPerYear).toBeNull();
  });
  it('quotes the largest customer share and money owed', () => {
    expect(story.customers.answer.figures.map((f) => f.key)).toEqual(['topCustomerShare', 'totalOutstanding', 'totalOverdue']);
  });
});

describe('story: products and stock', () => {
  it('stock pie is the non-zero ageing buckets', () => {
    const p = story.products.pie!;
    expect(p.title).toBe('Stock by days since last sale');
    const nz = Object.values(bundle.stock.buckets).filter((v) => v > 0);
    expect(p.slices.map((s) => s.value).sort()).toEqual([...nz].sort());
  });
  it('says so plainly when the books have no item data', () => {
    const bare = makeBooks({ months: 14 });
    for (const v of bare.vouchers) v.inventory = [];
    bare.stock = [];
    const r = analyseTally(bare);
    const s = explainTally(r.ix, r.bundle).products;
    expect(r.bundle.products.available).toBe(false);
    expect(r.bundle.stock.available).toBe(false);
    expect(s.answer.text).toMatch(/no item/i);
    expect(s.pie).toBeUndefined();
  });
  it('names the best and worst margin items', () => {
    const rows = bundle.products.rows.filter((r) => r.marginPct != null);
    const best = [...rows].sort((a, b) => b.marginPct! - a.marginPct!)[0];
    expect(story.products.answer.text).toContain((rows.length >= 2 ? best : bundle.products.rows[0]).item);
    if (rows.length >= 2) expect(story.products.answer.text).toContain(`${Math.round(best.marginPct! * 100)}%`);
  });
});

describe('story: cash', () => {
  it('line chart data matches the 13-week forecast', () => {
    const c = story.cash.cash!;
    expect(c.weeks.length).toBe(bundle.cash13.weeks.length);
    expect(c.minCash).toBe(bundle.cash13.minCash);
    expect(story.cash.answer.text).toContain(`week ${bundle.cash13.minWeek}`);
  });
  it('asks for more history instead of drawing an empty chart', () => {
    const s = explainTally(ix, { ...bundle, cash13: { ...bundle.cash13, weeks: [] } }).cash;
    expect(s.cash).toBeUndefined();
    expect(s.answer.text).toMatch(/more history/i);
  });
  it('asks for more history when the books cover under three months, even though a forecast exists', () => {
    const s = explainTally(ix, { ...bundle, owner: { ...bundle.owner, months: 2 } }).cash;
    expect(s.cash).toBeUndefined();
    expect(s.answer.text).toMatch(/more history/i);
  });
  it('never says the lowest point is week 0 when cash only rises', () => {
    const s = explainTally(ix, { ...bundle, cash13: { ...bundle.cash13, minWeek: 0, minCash: bundle.cash13.openingCash, firstShortfallWeek: null } }).cash;
    expect(s.answer.text).not.toMatch(/week 0/);
    expect(s.answer.text).toContain(fmtInr(bundle.cash13.openingCash));
  });
  it('times the funding action to the week the slower-customers path goes negative', () => {
    const base = bundle.cash13;
    const s = explainTally(ix, { ...bundle, cash13: { ...base, minCash: 100000, minWeek: 3, firstShortfallWeek: null, conservative: { ...(base.conservative ?? { weeks: [], assumptions: [] }), minCash: -50000, minWeek: 9, firstShortfallWeek: 8 } as any } }).cash;
    const a = s.actions.find((x) => /funding/i.test(x.text));
    expect(a?.text).toMatch(/before week 8/);
  });
  it('states a funding gap when cash goes negative', () => {
    const w = bundle.cash13.weeks.map((x, i) => (i === 3 ? { ...x, closing: -50000 } : x));
    const s = explainTally(ix, { ...bundle, cash13: { ...bundle.cash13, weeks: w, minCash: -50000, minWeek: 4, firstShortfallWeek: 4 } }).cash;
    expect(s.answer.text).toMatch(/runs short in week 4/);
    expect(s.actions.some((a) => /funding/i.test(a.text))).toBe(true);
  });
});

describe('story: customers copy', () => {
  it('says nothing is overdue instead of "₹0 of that"', () => {
    const s = explainTally(ix, { ...bundle, customers: { ...bundle.customers, totalOverdue: 0 } }).customers;
    expect(s.answer.text).not.toMatch(/₹0/);
    expect(s.answer.text).toMatch(/None of it is past its credit period/);
  });
});

describe('story: stock pie', () => {
  it('draws no pie when every stock bucket is empty', () => {
    const st = bundle.stock;
    const s = explainTally(ix, { ...bundle, stock: { ...st, buckets: Object.fromEntries(Object.keys(st.buckets).map((k) => [k, 0])) as any } }).products;
    expect(s.pie).toBeUndefined();
  });
});

describe('story: decisions', () => {
  it('names break-even and the costs whose class matters most', () => {
    expect(story.decisions.answer.text).toContain(fmtInr(bundle.owner.breakEven.salesPerMonth!));
    const sens = bundle.owner.breakEven.sensitivity.slice(0, 3);
    expect(sens.length).toBeGreaterThan(0);
    expect(story.decisions.actions.length).toBe(sens.length);
    sens.forEach((x, i) => expect(story.decisions.actions[i].text).toContain(x.ledger));
  });
});

describe('story: manual companies', () => {
  const period = (k: number) => ({ periodEnd: `2026-0${k + 1}-28`, label: `M${k + 1}`, months: 1, inputs: { M: 1, R: 100000 + k * 5000, VC: 60000, FC: 25000, PUR: 50000, INT: 0, BS_CASH: 40000, BS_INV: 5000, BS_AR: 8000, BS_AP: 6000, BS_EQ: 40000, BS_STB: 0, BS_LTB: 0 } });
  const m = analyseManual('Typed Co', [0, 1, 2, 3].map(period));
  it('covers only home and what-if', () => {
    const s = explainManual(m);
    expect(Object.keys(s).sort()).toEqual(['decisions', 'home']);
    expect(s.home!.question).toBe('How am I doing?');
  });
  it('quotes the same numbers as the saved period', () => {
    const r = m.report!.monthly;
    const s = explainManual(m).home!;
    expect(s.answer.text).toContain(fmtInr(r.Rm));
    expect(s.answer.figures.find((f) => f.key === 'salesPerMonth')!.value).toBeCloseTo(r.Rm, 6);
    expect(s.answer.figures.find((f) => f.key === 'profitPerMonth')!.value).toBeCloseTo(m.report!.totals.actualPL / m.report!.totals.M, 6);
    expect(allText(s)).not.toContain('—');
  });
  it('returns nothing when there is no period yet', () => {
    expect(explainManual(analyseManual('Empty', []))).toEqual({});
  });
  it('includes other income, inventory movement and non-cash costs in manual profit', () => {
    const inputs = { M: 12, R: 1200000, VC: 700000, FC: 300000, PUR: 600000, INT: 10000, OI: 50000, INV: 20000, NC: 15000, BS_CASH: 400000, BS_INV: 200000, BS_AR: 300000, BS_AP: 250000, BS_EQ: 800000, BS_STB: 0, BS_LTB: 100000 };
    const m = analyseManual('Typed Co', [{ periodEnd: '2026-03-28', label: 'Mar', months: 1, inputs }]);
    const expected = (m.report!.totals.R - m.report!.totals.VC - m.report!.totals.FC + m.report!.totals.OI + m.report!.totals.INV - m.report!.totals.NC) / m.report!.totals.M;
    const h = manualHome(m)!;
    expect(h.glance.profitPerMonth).toBeCloseTo(expected, 6);
    expect(h.glance.profitPerMonth).not.toBeCloseTo(m.report!.monthly.Rm - m.report!.monthly.VCm - m.report!.monthly.FCm, 6);
  });
});
