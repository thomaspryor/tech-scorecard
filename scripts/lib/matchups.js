// Which products get a /compare/ page. One rule for the site (src/lib/compare.ts imports this file) and for the daily
// refresh (scripts/write-comparisons.js writes each page's "Which should you get" copy), so the two always agree.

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
 * against this year's ("iPhone 17 Pro vs iPhone 18 Pro"). Every pair that qualifies gets a page. A price gap of 2x
 * or more (a budget phone against a flagship) is not a choice people make.
 */
const FAMILY_MAX_GAP_DAYS = 400;
const FAMILY_MAX_PRICE_RATIO = 2;
/** Release dates this close count as one lineup; further apart, it is older against newer. */
const SAME_LINEUP_DAYS = 60;

/**
 * @typedef {{outletId: string, outlet: {tier: number, name: string}}} MatchReview
 * @typedef {{id: string, slug: string, name: string, category: string, brand: string, art: {kind: string}, releaseDate: string,
 *   launchPrice: number | null, reviews: MatchReview[]}} MatchProduct
 */

/**
 * The product line a name belongs to: brand, numbers, years and brackets removed, so "iPhone 17 Pro" and "iPhone 18
 * Pro" match but "iPhone 17 Pro" and "iPhone 17e" do not. Only two models of one line are older against newer.
 * @param {{name: string, brand: string}} p
 */
function productLine(p) {
  return p.name
    .toLowerCase()
    .replace(p.brand.toLowerCase(), '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[^a-z]+/g, ' ')
    .trim();
}

/** @param {string} x @param {string} y */
const days = (x, y) => Math.abs(Date.parse(x) - Date.parse(y)) / 864e5;

/**
 * Outlets that reviewed both, top tier first.
 * @template {MatchProduct} P
 * @param {P} a
 * @param {P} b
 * @returns {{a: P['reviews'][number], b: P['reviews'][number]}[]}
 */
function sharedOutlets(a, b) {
  const byOutlet = new Map(b.reviews.map((r) => [r.outletId, r]));
  return a.reviews
    .filter((r) => byOutlet.has(r.outletId))
    .map((r) => ({ a: r, b: /** @type {P['reviews'][number]} */ (byOutlet.get(r.outletId)) }))
    .sort((x, y) => x.a.outlet.tier - y.a.outlet.tier || x.a.outlet.name.localeCompare(y.a.outlet.name));
}

/**
 * Pairs a shopper would weigh against each other, all in one category and form factor, both well reviewed, with
 * many outlets in common. Same-brand pairs (lineup and generations) are all kept; rival pairs are capped per product
 * and per category, most shared outlets first. `keep` holds published slugs (the keys of data/comparisons.json): those
 * stay while both products are still on the site with MIN_REVIEWS reviews, a launch price and the same category and
 * form factor, so a URL Google has indexed does not turn into a 404 when counts or prices shift. Pure, so tests can feed it small lists.
 * @template {MatchProduct} P
 * @param {P[]} products
 * @param {string[]} [keep]
 * @returns {{slug: string, kind: 'rival' | 'lineup' | 'generations', a: P, b: P, shared: {a: P['reviews'][number], b: P['reviews'][number]}[]}[]}
 */
function buildMatchups(products, keep = []) {
  const kept = new Set(keep);
  const eligible = products.filter((p) => p.reviews.length >= MIN_REVIEWS && p.launchPrice != null);
  /** @typedef {ReturnType<typeof buildMatchups<P>>[number]} M */
  /** @type {M[]} */
  const family = [];
  /** @type {M[]} */
  const rivals = [];
  /** @type {M[]} */
  const sticky = [];
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const [x, y] = [eligible[i], eligible[j]];
      if (x.category !== y.category || x.art.kind !== y.art.kind) continue;
      const sameBrand = x.brand === y.brand;
      const gap = days(x.releaseDate, y.releaseDate);
      /** @type {'rival' | 'lineup' | 'generations'} */
      const kind = !sameBrand
        ? 'rival'
        : gap > SAME_LINEUP_DAYS && productLine(x) === productLine(y)
          ? 'generations'
          : 'lineup';
      // The older product goes first (a tie goes to the slug), an order a new review or price change cannot flip, so an
      // indexed URL stays put. A published slug keeps whichever order it was published in.
      let [a, b] =
        x.releaseDate < y.releaseDate || (x.releaseDate === y.releaseDate && x.slug < y.slug) ? [x, y] : [y, x];
      if (kept.has(`${b.slug}-vs-${a.slug}`)) [a, b] = [b, a];
      const slug = `${a.slug}-vs-${b.slug}`;
      const shared = sharedOutlets(a, b);
      // Kept pages still need both products here: on the site, in one category and form factor, with enough reviews.
      if (kept.has(slug) && shared.length > 0) {
        sticky.push({ slug, kind, a, b, shared });
        continue;
      }
      // Wearables mix glasses, rings, bands and headsets, so two brands there are rarely the same kind of thing.
      if (!sameBrand && x.category === 'wearable') continue;
      const ratio =
        Math.max(/** @type {number} */ (x.launchPrice), /** @type {number} */ (y.launchPrice)) /
        Math.min(/** @type {number} */ (x.launchPrice), /** @type {number} */ (y.launchPrice));
      if (gap > (sameBrand ? FAMILY_MAX_GAP_DAYS : RIVAL_MAX_GAP_DAYS)) continue;
      if (ratio >= (sameBrand ? FAMILY_MAX_PRICE_RATIO : RIVAL_MAX_PRICE_RATIO)) continue;
      if (shared.length < MIN_SHARED) continue;
      (sameBrand ? family : rivals).push({ slug, kind, a, b, shared });
    }
  }
  /** @param {M} m @param {M} n */
  const byShared = (m, n) => n.shared.length - m.shared.length || m.slug.localeCompare(n.slug);
  rivals.sort(byShared);

  /** @type {Map<string, number>} */
  const perProduct = new Map();
  /** @type {Map<string, number>} */
  const perCategory = new Map();
  for (const m of sticky.filter((s) => s.kind === 'rival')) {
    perProduct.set(m.a.id, (perProduct.get(m.a.id) ?? 0) + 1);
    perProduct.set(m.b.id, (perProduct.get(m.b.id) ?? 0) + 1);
    perCategory.set(m.a.category, (perCategory.get(m.a.category) ?? 0) + 1);
  }
  /** @type {M[]} */
  const keptRivals = [];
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
  return [...sticky, ...family, ...keptRivals].sort(byShared);
}

module.exports = { buildMatchups, productLine, MIN_REVIEWS, MIN_SHARED };
