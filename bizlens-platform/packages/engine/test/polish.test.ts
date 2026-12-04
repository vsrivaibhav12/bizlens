import { describe, expect, it } from 'vitest';
import { analyseManual, analyseTally, explainManual, explainTally, fmtInr } from '../src/index.ts';
import { makeBooks } from './fixtures.ts';

const books = makeBooks({ months: 14 });
const { ix, bundle } = analyseTally(books);
const story = explainTally(ix, bundle);

const strings = (v: unknown, out: string[] = []): string[] => {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
  return out;
};

describe('rupee wording', () => {
  it.each([
    [76500, '₹76,500'], [12000, '₹12,000'], [999, '₹999'], [150000, '₹1.50 L'], [25000000, '₹2.50 Cr'], [-76500, '−₹76,500'], [0, '₹0'],
  ])('writes %d as %s', (n, want) => expect(fmtInr(n)).toBe(want));
  it('says n/a for a number that is not there', () => {
    expect(fmtInr(NaN)).toBe('n/a');
    expect(fmtInr(Infinity)).toBe('n/a');
  });
  it('never uses the K unit anywhere in what the owner reads', () => {
    const all = [...strings(bundle), ...strings(story)];
    expect(all.filter((s) => /₹\s?[\d.,]+\s?K\b/.test(s))).toEqual([]);
  });
});

describe('copy rules across everything the engine writes', () => {
  const manual = analyseManual('Typed Co', [0, 1, 2, 3].map((k) => ({ periodEnd: `2026-0${k + 1}-28`, label: `M${k + 1}`, months: 1, inputs: { M: 1, R: 100000 + k * 5000, VC: 60000, FC: 25000, PUR: 50000, INT: 0, BS_CASH: 40000, BS_INV: 5000, BS_AR: 8000, BS_AP: 6000, BS_EQ: 40000, BS_STB: 0, BS_LTB: 0 } })));
  const sources: [string, unknown][] = [['analysis', bundle], ['story', story], ['manual analysis', manual], ['manual story', explainManual(manual)]];
  it.each(sources)('has no em dash in the %s', (_n, v) => {
    expect(strings(v).filter((s) => s.includes('—'))).toEqual([]);
  });
});

describe('cash page numbers agree with each other', () => {
  it('quotes loan cover with the same decimals as the figure on the page', () => {
    expect(bundle.loan.value).not.toBeNull();
    const l = story.cash.meaning.find((x) => /cover loan payments/.test(x.text))!;
    expect(l.text).toContain(`${bundle.loan.value!.toFixed(1)} times`);
  });
});

describe('customer concentration', () => {
  it('says how many customers there are so "top 5" is never shown for fewer', () => {
    expect(bundle.customers.concentration.count).toBe(bundle.customers.rows.length);
  });
});
