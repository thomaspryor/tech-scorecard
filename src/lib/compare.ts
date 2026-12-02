import { getScoredProducts, type ScoredProduct } from './data';
import type { ScoredReview } from './engine';

/** Each product needs this many reviews, so neither side of a matchup is an early score. */
const MIN_REVIEWS = 8;
/** Outlets that reviewed both: the head-to-head table is the page's reason to exist. */
const MIN_SHARED = 7;
/** Rivals: other brands of one generation and price band, the products shoppers weigh against each other. */
const RIVAL_MAX_GAP_DAYS = 200;
const RIVAL_MAX_PRICE_RATIO = 1.5;
/** Rival pages per product and per category, so a few popular products do not take every slot. */
const RIVAL_MAX_PER_PRODUCT = 3;
const RIVAL_MAX_PER_CATEGORY = 6;
/**
 * Family: one brand's models of the same kind, this year's lineup ("iPhone 17 vs iPhone 17 Pro") and last year's
 * against this year's ("iPhone 17 Pro vs iPhone 18 Pro"). Every pair that qualifies gets a page. A price gap over 2x
 * (a budget phone against a flagship) is not a choice people make.
 */
const FAMILY_MAX_GAP_DAYS = 400;
const FAMILY_MAX_PRICE_RATIO = 2;
/** Release dates this close count as one lineup; further apart, it is older against newer. */
const SAME_LINEUP_DAYS = 60;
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

const days = (x: string, y: string) => Math.abs(Date.parse(x) - Date.parse(y)) / 864e5;

function sharedOutlets(a: ScoredProduct, b: ScoredProduct): SharedOutlet[] {
  const byOutlet = new Map(b.reviews.map((r) => [r.outletId, r]));
  return a.reviews
    .filter((r) => byOutlet.has(r.outletId))
    .map((r) => ({ a: r, b: byOutlet.get(r.outletId)! }))
    .sort((x, y) => x.a.outlet.tier - y.a.outlet.tier || x.a.outlet.name.localeCompare(y.a.outlet.name));
}

/**
 * Pairs a shopper would weigh against each other, all in one category and form factor, both well reviewed, with
 * many outlets in common. Same-brand pairs (lineup and upgrade) are all kept; rival pairs are capped per product
 * and per category, most shared outlets first. Pure so tests can feed it small lists.
 */
export function buildMatchups(products: ScoredProduct[]): Matchup[] {
  const eligible = products.filter((p) => p.reviewCount >= MIN_REVIEWS && p.launchPrice != null);
  const family: Matchup[] = [];
  const rivals: Matchup[] = [];
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const [x, y] = [eligible[i], eligible[j]];
      if (x.category !== y.category || x.art.kind !== y.art.kind) continue;
      const sameBrand = x.brand === y.brand;
      // Wearables mix glasses, rings, bands and headsets, so two brands there are rarely the same kind of thing.
      if (!sameBrand && x.category === 'wearable') continue;
      const gap = days(x.releaseDate, y.releaseDate);
      const ratio = Math.max(x.launchPrice!, y.launchPrice!) / Math.min(x.launchPrice!, y.launchPrice!);
      if (gap > (sameBrand ? FAMILY_MAX_GAP_DAYS : RIVAL_MAX_GAP_DAYS)) continue;
      if (ratio >= (sameBrand ? FAMILY_MAX_PRICE_RATIO : RIVAL_MAX_PRICE_RATIO)) continue;
      const kind = !sameBrand ? 'rival' : gap <= SAME_LINEUP_DAYS ? 'lineup' : 'generations';
      // Generations read old then new ("iPhone 17 Pro vs iPhone 18 Pro"); otherwise the better-known product goes first.
      const [a, b] =
        kind === 'generations'
          ? x.releaseDate < y.releaseDate
            ? [x, y]
            : [y, x]
          : x.reviewCount >= y.reviewCount
            ? [x, y]
            : [y, x];
      const shared = sharedOutlets(a, b);
      if (shared.length < MIN_SHARED) continue;
      (sameBrand ? family : rivals).push({ slug: `${a.slug}-vs-${b.slug}`, kind, a, b, shared });
    }
  }
  const byShared = (m: Matchup, n: Matchup) => n.shared.length - m.shared.length || m.slug.localeCompare(n.slug);
  rivals.sort(byShared);

  const perProduct = new Map<string, number>();
  const perCategory = new Map<string, number>();
  const keptRivals: Matchup[] = [];
  for (const m of rivals) {
    const c = m.a.category;
    if (
      (perProduct.get(m.a.id) ?? 0) >= RIVAL_MAX_PER_PRODUCT ||
      (perProduct.get(m.b.id) ?? 0) >= RIVAL_MAX_PER_PRODUCT
    )
      continue;
    if ((perCategory.get(c) ?? 0) >= RIVAL_MAX_PER_CATEGORY) continue;
    keptRivals.push(m);
    perProduct.set(m.a.id, (perProduct.get(m.a.id) ?? 0) + 1);
    perProduct.set(m.b.id, (perProduct.get(m.b.id) ?? 0) + 1);
    perCategory.set(c, (perCategory.get(c) ?? 0) + 1);
  }
  return [...family, ...keptRivals].sort(byShared);
}

let cache: Matchup[] | null = null;

export function getMatchups(): Matchup[] {
  return (cache ??= buildMatchups(getScoredProducts()));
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
