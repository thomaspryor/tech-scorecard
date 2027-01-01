import type { Product } from './data-types';
import { getRankedProducts, type ScoredProduct } from './data';
import roundupSlugs from '../../data/roundup-slugs.json';
import summariesJson from '../../data/list-summaries.json';
// One rule for the site and the daily refresh (which writes each list's summary): see these files.
import { buildRoundups, type Roundup as RoundupOf } from '../../scripts/lib/roundups';
import { NEW_PAGES_PAUSED } from '../../scripts/lib/new-pages';

export type Roundup = RoundupOf<ScoredProduct>;

const summaries = summariesJson as Record<string, { summary: string; products: string[] } | undefined>;

/**
 * What to pick from the list and why, once written and fact-checked (scripts/write-list-summaries.js). Hidden when a
 * product it was written from has left the list, until the refresh writes a new one.
 */
export function roundupSummary(r: Pick<Roundup, 'slug' | 'products'>, all = summaries): string | undefined {
  const s = all[r.slug];
  const ids = new Set(r.products.map((p) => p.id));
  return s?.products.every((id) => ids.has(id)) ? s.summary : undefined;
}

let cache: Roundup[] | null = null;

export function getRoundups(): Roundup[] {
  return (cache ??= buildRoundups(getRankedProducts(), roundupSlugs.slugs, { onlyKept: NEW_PAGES_PAUSED }));
}

export function getRoundup(slug: string): Roundup | undefined {
  return getRoundups().find((r) => r.slug === slug);
}

/** The roundups worth linking from a product page: its brand page, then the tightest price page it is on. */
export function roundupsFor(product: Pick<Product, 'id' | 'brand' | 'category' | 'launchPrice'>): Roundup[] {
  const all = getRoundups().filter((r) => r.products.some((p) => p.id === product.id));
  const brand = all.find((r) => r.kind === 'brand' && r.brand === product.brand);
  const price = all
    .filter(
      (r) =>
        r.kind === 'price' &&
        (r.category == null || r.category === product.category) &&
        product.launchPrice != null &&
        product.launchPrice < (r.cap ?? 0),
    )
    // Same-category pages first, then the lowest ceiling: "phones under $800" says more than "tech under $1,000".
    .sort((a, b) => Number(b.category != null) - Number(a.category != null) || (a.cap ?? 0) - (b.cap ?? 0))[0];
  return [brand, price].filter((r): r is Roundup => r != null);
}
