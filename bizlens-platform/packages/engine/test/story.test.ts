import { describe, expect, it } from 'vitest';
import { analyseTally, buildHome, explainTally, figureValue, type PageKey, type PageStory } from '../src/index.ts';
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
