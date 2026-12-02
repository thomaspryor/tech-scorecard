import { getScoredProducts, type ScoredProduct } from './data';
import type { ScoredReview } from './engine';

/** Each product needs this many reviews, so neither side of a matchup is an early score. */
const MIN_REVIEWS = 8;
/** Outlets that reviewed both: the head-to-head table is the page's reason to exist. */
const MIN_SHARED = 7;
/** Shoppers weigh products of one generation and price band against each other. */
const MAX_RELEASE_GAP_DAYS = 200;
const MAX_PRICE_RATIO = 1.5;
const MAX_PER_PRODUCT = 2;
const MAX_PER_CATEGORY = 4;
const MAX_MATCHUPS = 20;
/** Scores this close read as a tie in the verdict line. */
export const TIE_WITHIN = 2;

export interface SharedOutlet {
  a: ScoredReview;
  b: ScoredReview;
}

export interface Matchup {
  /** URL segment under /compare/: "<a-slug>-vs-<b-slug>". */
  slug: string;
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
 * Pairs a shopper would weigh against each other: same category and form factor, same generation, similar
 * launch price, both well reviewed, and many outlets in common. Most shared outlets first, capped per product
 * and per category so the set stays varied. Pure so tests can feed it small lists.
 */
export function buildMatchups(products: ScoredProduct[]): Matchup[] {
  const eligible = products.filter((p) => p.reviewCount >= MIN_REVIEWS && p.launchPrice != null);
  const candidates: Matchup[] = [];
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const [x, y] = [eligible[i], eligible[j]];
      if (x.category !== y.category || x.art.kind !== y.art.kind) continue;
      if (days(x.releaseDate, y.releaseDate) > MAX_RELEASE_GAP_DAYS) continue;
      const lo = Math.min(x.launchPrice!, y.launchPrice!);
      const hi = Math.max(x.launchPrice!, y.launchPrice!);
      if (hi / lo > MAX_PRICE_RATIO) continue;
      // The better-known product (more reviews) goes first, as people type it.
      const [a, b] = x.reviewCount >= y.reviewCount ? [x, y] : [y, x];
      const shared = sharedOutlets(a, b);
      if (shared.length < MIN_SHARED) continue;
      candidates.push({ slug: `${a.slug}-vs-${b.slug}`, a, b, shared });
    }
  }
  candidates.sort((m, n) => n.shared.length - m.shared.length || m.slug.localeCompare(n.slug));

  const perProduct = new Map<string, number>();
  const perCategory = new Map<string, number>();
  const out: Matchup[] = [];
  for (const m of candidates) {
    if (out.length >= MAX_MATCHUPS) break;
    const c = m.a.category;
    if ((perProduct.get(m.a.id) ?? 0) >= MAX_PER_PRODUCT || (perProduct.get(m.b.id) ?? 0) >= MAX_PER_PRODUCT) continue;
    if ((perCategory.get(c) ?? 0) >= MAX_PER_CATEGORY) continue;
    out.push(m);
    perProduct.set(m.a.id, (perProduct.get(m.a.id) ?? 0) + 1);
    perProduct.set(m.b.id, (perProduct.get(m.b.id) ?? 0) + 1);
    perCategory.set(c, (perCategory.get(c) ?? 0) + 1);
  }
  return out;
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
