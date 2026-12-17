// Rules for new launches found by the weekly refresh, kept free of I/O so they can be tested.

/** A product the refresh adds is kept only with at least this many verified reviews. */
const MIN_REVIEWS_NEW_PRODUCT = 3;
/** Launches older than this are not "new"; the search prompt asks for the same window. */
const LAUNCH_WINDOW_DAYS = 45;
/**
 * A candidate is a product we already have under another name when at least half of its reviews (and at
 * least 2) are pages already on the site. A sibling reviewed in a few combined articles
 * (Buds4 and Buds4 Pro share 2 pages) stays a new product.
 * @param {number} shared review URLs already on the site
 * @param {number} total review URLs the candidate collected
 */
const isRenamedDuplicate = (shared, total) => shared >= Math.max(2, Math.ceil(total / 2));

/** Lowercase letters and digits only, with "+" spelled out so "Galaxy S26+" stays apart from "Galaxy S26". */
const norm = (/** @type {string} */ s) =>
  s
    .toLowerCase()
    .replace(/\+/g, 'plus')
    .replace(/[^a-z0-9]/g, '');

/** The name without a leading brand: "Samsung Galaxy S26 Ultra" -> "galaxys26ultra". */
function bareName(/** @type {string} */ name, /** @type {string} */ brand) {
  const n = norm(name);
  const b = norm(brand);
  return b && n.startsWith(b) && n.length > b.length ? n.slice(b.length) : n;
}

/**
 * The existing product a launch candidate duplicates, or undefined. Brandless names are compared
 * only within the same brand, so "OnePlus 15" never matches another brand's "15".
 * @param {{name: string, brand: string, id: string}} candidate
 * @param {{name: string, brand: string, id: string, slug?: string}[]} products
 */
function knownProduct(candidate, products) {
  const full = norm(candidate.name);
  const bare = bareName(candidate.name, candidate.brand);
  const brand = norm(candidate.brand);
  return products.find(
    (p) =>
      p.id === candidate.id ||
      p.slug === candidate.id ||
      norm(p.name) === full ||
      (norm(p.brand) === brand && bareName(p.name, p.brand) === bare),
  );
}

/** Review URLs compared without scheme, "www.", query, hash or trailing slash. */
function urlKey(/** @type {string} */ u) {
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return u;
  }
}

/**
 * How many of `urls` are already reviews on the site.
 * @param {string[]} urls
 * @param {{url: string}[]} reviews
 */
function sharedReviewUrls(urls, reviews) {
  const have = new Set(reviews.map((r) => urlKey(r.url)));
  return urls.filter((u) => have.has(urlKey(u))).length;
}

/**
 * The brand as the site already spells it ("ASUS" from the search becomes the site's "Asus"), so a
 * new product lands on the same brand page as the others.
 * @param {string} brand
 * @param {{brand: string}[]} products
 * @param {string} [name] the product name as found
 */
function siteBrand(brand, products, name = '') {
  const b = brand.trim();
  // A co-brand the site already uses that the name starts with wins: "Oakley Meta HSTN" is an "Oakley Meta" product.
  const lead = products
    .map((p) => p.brand)
    .filter((x) => norm(x).length > norm(b).length && norm(name).startsWith(norm(x)))
    .sort((x, y) => y.length - x.length)[0];
  return lead ?? products.find((p) => norm(p.brand) === norm(b))?.brand ?? b;
}

/**
 * The product name the way the site writes it: brand first ("iPad mini (A20 Pro)" -> "Apple iPad mini (A20 Pro)"),
 * with the search's spacing tidied.
 * @param {string} name
 * @param {string} brand
 */
function siteName(name, brand) {
  const n = name.trim().replace(/\s+/g, ' ');
  const b = brand.trim();
  if (!b || norm(n).startsWith(norm(b))) {
    // Already starts with the brand: use the site's spelling of it ("ASUS ProArt" -> "Asus ProArt").
    const words = b.split(' ').length;
    const head = n.split(' ').slice(0, words).join(' ');
    return b && norm(head) === norm(b) ? `${b}${n.slice(head.length)}` : n;
  }
  return `${b} ${n}`;
}

/**
 * Whether a product page address is a stand-in a search wrote instead of a real link: Amazon "dp/B0XXXXXX" or
 * "dp/B0D1234567" (seen 2026-12-14 to 12-17). Such an address is never fetched; the page is searched for instead.
 * @param {string} u
 */
function placeholderUrl(u) {
  return /X{4,}|x{4,}|1234567|0000000|example\.com/.test(u || '');
}

module.exports = {
  placeholderUrl,
  MIN_REVIEWS_NEW_PRODUCT,
  LAUNCH_WINDOW_DAYS,
  isRenamedDuplicate,
  knownProduct,
  siteBrand,
  siteName,
  sharedReviewUrls,
  urlKey,
};
