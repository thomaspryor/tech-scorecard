import { getScoredProducts, type ScoredProduct } from './data';
import type { ScoredReview } from './engine';
import comparisonsJson from '../../data/comparisons.json';
// One selection rule for the site and the daily refresh (which writes each page's copy): see that file.
import { buildMatchups as pick } from '../../scripts/lib/matchups';

/** Scores this close read as a tie in the verdict line. */
export const TIE_WITHIN = 2;

export interface SharedOutlet {
  a: ScoredReview;
  b: ScoredReview;
}

export interface Matchup {
  /** URL segment under /compare/: "<a-slug>-vs-<b-slug>". */
  slug: string;
  /** rival: two brands; lineup: one brand, released together; generations: one brand, an older model against a newer one. */
  kind: 'rival' | 'lineup' | 'generations';
  a: ScoredProduct;
  b: ScoredProduct;
  /** Outlets that reviewed both, best known first. */
  shared: SharedOutlet[];
}

/** Written by scripts/write-comparisons.js from the two products' reviews; checked by a second model. */
export interface MatchupCopy {
  /** Inputs the copy was written from; a change means it is written again. */
  hash: string;
  /** YYYY-MM-DD */
  written: string;
  /** 2-3 sentences: which to get, and for whom, as the critics see it. */
  whichToGet: string;
  /** 3-4 short lines on what is different. */
  differences: string[];
}

const copy = comparisonsJson as Record<string, MatchupCopy>;

/** The "Which should you get" copy for a matchup, when it has been written and checked. */
export function matchupCopy(slug: string): MatchupCopy | undefined {
  return copy[slug];
}

/** All matchups the site publishes. See scripts/lib/matchups.js for the rules. */
export function buildMatchups(products: ScoredProduct[], keep: string[] = []): Matchup[] {
  return pick(products, keep);
}

let cache: Matchup[] | null = null;

export function getMatchups(): Matchup[] {
  // A page is published only with its "Which should you get" copy, which passed the fact check: without it the page
  // repeats the two product pages and reads as thin. Every page with copy is also kept (the keep list is the copy's
  // keys), so a published URL survives price and review-count changes. scripts/write-comparisons.js writes new copy on
  // each daily run, and a published page keeps its last checked copy if a rewrite fails.
  return (cache ??= buildMatchups(getScoredProducts(), Object.keys(copy)).filter((m) => copy[m.slug]));
}

export function getMatchup(slug: string): Matchup | undefined {
  return getMatchups().find((m) => m.slug === slug);
}

/** How the shared outlets split: each outlet's score for A against its score for B. */
export function tally(m: Matchup) {
  let a = 0;
  let b = 0;
  let tie = 0;
  for (const s of m.shared) {
    if (s.a.score > s.b.score) a++;
    else if (s.b.score > s.a.score) b++;
    else tie++;
  }
  return { a, b, tie };
}

/** Spec labels that mean the same thing, so "Battery life" on one product lines up with "Battery" on the other. */
const SPEC_ALIASES: Record<string, string> = {
  'battery life': 'battery',
  'battery (earbuds)': 'battery',
  'noise cancellation': 'noise cancelling',
  'noise control': 'noise cancelling',
  'water and dust resistance': 'water resistance',
  processor: 'chip',
};
const specKey = (label: string) => {
  const l = label.trim().toLowerCase();
  return SPEC_ALIASES[l] ?? l;
};
/** Fewer matching rows than this and the table says too little to show. */
export const MIN_SPEC_ROWS = 3;

/**
 * Spec rows both products have, in A's order. A spec only one product lists is left out: a blank cell would read as
 * "does not have it", which the data does not say.
 */
export function specRows(m: Pick<Matchup, 'a' | 'b'>): { label: string; a: string; b: string }[] {
  const b = new Map(m.b.specs.map((s) => [specKey(s.label), s.value]));
  return m.a.specs
    .filter((s) => b.has(specKey(s.label)))
    .map((s) => ({ label: s.label, a: s.value, b: b.get(specKey(s.label))! }));
}
