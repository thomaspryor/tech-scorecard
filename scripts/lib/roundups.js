// Which /best/<slug>/ list pages the site has, and what is on each. One rule for the site (src/lib/roundups.ts imports
// this file) and for the daily refresh (scripts/write-list-summaries.js writes each list's summary), so the two agree.
const config = require('../../src/config/categories.json');

/** A roundup needs this many scored products, or it is a thin page. */
const MIN_PRODUCTS_FOR_ROUNDUP = 4;
/** A price page is skipped when it would list (nearly) the whole parent list, so the two pages would be near-duplicates. */
const MIN_LEFT_OUT = 2;
/** Within one list, the next price cap must add at least this many products over the previous page. */
const MIN_ADDED_PER_STEP = 3;
const OVERALL_CAPS = [200, 300, 500, 1000];
const CATEGORY_CAPS = [200, 300, 500, 800, 1000, 1500];

/**
 * @template P
 * @typedef {object} Roundup
 * @property {string} slug URL segment under /best/.
 * @property {'brand' | 'price'} kind
 * @property {string} subject What the list is of, lower case after "Best": "Apple products", "tech under $500", "phones under $800".
 * @property {import('../../src/lib/data-types').Category} [category] Set on price roundups limited to one category.
 * @property {string} [brand]
 * @property {number} [cap] Launch-price ceiling in USD, exclusive. Set on price roundups.
 * @property {P[]} products Scored products, best first.
 */

/** @param {string} text */
function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** @param {number} usd */
const price = (usd) => `$${usd.toLocaleString('en-US')}`;

/**
 * Narrow "best of" pages built only from the data: one per brand with enough products, plus launch-price
 * ladders ("tech under $500", "phones under $800"). `products` must be sorted best first (getRankedProducts is).
 * A slug in `keep` (the published list in data/roundup-slugs.json) skips the size and duplicate rules, so an
 * indexed URL does not vanish when counts shift; it only needs one product. With `onlyKept`, no other page is made
 * (scripts/lib/new-pages.js). Pure so tests can feed it small lists.
 * @template {{id: string, brand: string, category: string, launchPrice: number | null}} P
 * @param {P[]} products
 * @param {string[]} [keep]
 * @param {{onlyKept?: boolean}} [opts]
 * @returns {Roundup<P>[]}
 */
function buildRoundups(products, keep = [], { onlyKept = false } = {}) {
  const kept = new Set(keep);
  /** @type {Roundup<P>[]} */
  const out = [];
  const seenSets = new Set();
  const slugs = new Set();
  const add = (/** @type {Roundup<P>} */ r) => {
    const key = r.products
      .map((p) => p.id)
      .sort()
      .join('|');
    const sticky = kept.has(r.slug);
    if (r.products.length === 0 || slugs.has(r.slug)) return false;
    if (!sticky && (onlyKept || r.products.length < MIN_PRODUCTS_FOR_ROUNDUP || seenSets.has(key))) return false;
    seenSets.add(key);
    slugs.add(r.slug);
    out.push(r);
    return true;
  };
  const under = (/** @type {P[]} */ list, /** @type {number} */ cap) =>
    list.filter((p) => p.launchPrice != null && p.launchPrice < cap);

  const brands = [...new Set(products.map((p) => p.brand))];
  for (const brand of brands) {
    add({
      slug: slugify(brand),
      kind: 'brand',
      subject: `${brand} products`,
      brand,
      products: products.filter((p) => p.brand === brand),
    });
  }

  let previous = 0;
  for (const cap of OVERALL_CAPS) {
    const list = under(products, cap);
    if (
      !kept.has(`under-${cap}`) &&
      (list.length > products.length - MIN_LEFT_OUT || list.length - previous < MIN_ADDED_PER_STEP)
    )
      continue;
    if (add({ slug: `under-${cap}`, kind: 'price', subject: `tech under ${price(cap)}`, cap, products: list }))
      previous = list.length;
  }

  for (const category of /** @type {import('../../src/lib/data-types').Category[]} */ (config.categories)) {
    const inCategory = products.filter((p) => p.category === category);
    const plural = config.plurals[category].toLowerCase();
    previous = 0;
    for (const cap of CATEGORY_CAPS) {
      const list = under(inCategory, cap);
      const slug = `${plural}-under-${cap}`;
      if (
        !kept.has(slug) &&
        (list.length > inCategory.length - MIN_LEFT_OUT || list.length - previous < MIN_ADDED_PER_STEP)
      )
        continue;
      if (add({ slug, kind: 'price', subject: `${plural} under ${price(cap)}`, category, cap, products: list }))
        previous = list.length;
    }
  }
  return out;
}

module.exports = { buildRoundups, MIN_PRODUCTS_FOR_ROUNDUP };
