/** Mirrors the engine's PageStory (packages/engine/src/story.ts). The web app only renders it; it never writes a sentence. */
export type PageKey = 'home' | 'costs' | 'customers' | 'products' | 'cash' | 'decisions';
export type Tone = 'good' | 'warn' | 'bad';
export interface StoryLine { text: string; figures: { key: string; value: number }[]; tone?: Tone }
export interface StoryAction { text: string; impactPerYear: number | null; page?: PageKey; basis: string }
export interface Slice { label: string; value: number; kind: 'variable' | 'fixed' | 'tax' | 'profit' | 'other' }
export interface CashLine { weeks: { week: number; closing: number }[]; minWeek: number; minCash: number }
export interface PageStory {
  key: PageKey; question: string; answer: StoryLine; meaning: StoryLine[]; actions: StoryAction[]; caveats: string[];
  pie?: { title: string; slices: Slice[] };
  cash?: CashLine;
}
export type Stories = Partial<Record<PageKey, PageStory>>;
