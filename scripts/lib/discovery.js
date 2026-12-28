// Finding review URLs by searching each outlet for the product, instead of asking a model to remember them. Gemini with Google
// Search grounding returns many URLs that do not exist (about half of the backfill's candidate pages were "page missing"), so the
// primary source is a Google query per outlet, `site:<domain> "<product>" review`, through ScrapingDog's Google endpoint (the key the
// fetch ladder already uses, SCRAPINGDOG_API_KEY). Every result still goes through the same page checks and the word-for-word quote
// check as any other candidate: the search only FINDS pages. Without a key, or when searches keep failing, the caller falls back to Gemini.
//
// Cost control: every search is counted in the fetch ladder's usage log (shared by every script of the run) against a per-product
// and a per-run limit, and its time against SERP_TIME_CAP_S (kept apart from the ladder's time for paid page reads); answers are
// cached for the run, so asking the same question twice costs nothing.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  dir,
  takeSerpRequest,
  recordSerpTime,
  readUsage,
  serpBudgetLeft,
  serpTimeLeft,
  unreadableHost,
} = require('./fetch-ladder');
const { MODEL_WORD, matchProduct, mentionsSibling } = require('./feeds');
const { outletFor } = require('./outlets');

const SEARCH_TIMEOUT_MS = 30_000;
/** Results kept per outlet, best first: one is usually the review, a second covers a joint or follow-up piece. */
const PER_OUTLET = 2;
/** After this many failed searches in a row the search is treated as down for the rest of the process. */
const MAX_FAILURES = 3;
let failures = 0;
/**
 * How early a review may be dated before the product goes on sale. buildReview in scripts/refresh.js rejects a page dated earlier
 * (it reads the page's own date), so a search result Google dates earlier is dropped before it costs a page fetch.
 */
const LAUNCH_GRACE_DAYS = 21;
/** Search results dropped in this process because Google dated them before launch (printed with the run's skip counts). */
let datedBeforeLaunch = 0;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * A Google result's date as YYYY-MM-DD, or '' when it is missing or not a calendar date ("3 days ago" is left alone).
 * "Feb 18, 2026" and "18 Feb 2026" -> "2026-02-18".
 * @param {unknown} s
 */
function serpDate(s) {
  if (typeof s !== 'string') return '';
  const t = s.trim();
  const mdy = t.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(20\d\d)$/i); // Feb 18, 2026
  const dmy = t.match(/^(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(20\d\d)$/i); // 18 Feb 2026
  const m = mdy || (dmy && [dmy[0], dmy[2], dmy[1], dmy[3]]);
  if (!m) return '';
  const month = MONTHS.indexOf(m[1].toLowerCase());
  const day = Number(m[2]);
  if (month < 0 || day < 1 || day > 31) return '';
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The first day a review of the product can be dated, or '' when its release date does not parse ("2026-13-01"), which turns the
 * date check off rather than throwing.
 * @param {{releaseDate?: string}} product
 */
function earliestDate({ releaseDate = '' }) {
  const launch = /^\d{4}-\d{2}-\d{2}$/.test(releaseDate) ? Date.parse(releaseDate) : NaN;
  return Number.isNaN(launch) ? '' : new Date(launch - LAUNCH_GRACE_DAYS * 864e5).toISOString().slice(0, 10);
}

/** True when a search can be tried: a key is set and the search has not failed repeatedly. */
const available = () => !!process.env.SCRAPINGDOG_API_KEY && failures < MAX_FAILURES;

/**
 * The name as a search phrase: brackets opened, years and storage sizes dropped, "+" spelled out.
 * "MacBook Air (M5, 2026)" -> "MacBook Air M5", "Galaxy S26+" -> "Galaxy S26 Plus".
 * @param {string} name
 */
function searchName(name) {
  return name
    .replace(/\(([^)]*)\)/g, (_, /** @type {string} */ inner) =>
      inner
        .split(/,\s*/)
        .filter((x) => !/^(20\d\d|\d+\s?(gb|tb)|\d+(\.\d+)?[- ]?inch)$/i.test(x.trim()))
        .join(' '),
    )
    .replace(/\+/g, ' Plus')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {string} query */
const cacheFile = (query) => path.join(dir(), 'serp', `${crypto.createHash('md5').update(query).digest('hex')}.json`);

/**
 * Google's own redirect links (google.com/url?...&url=<opaque token>), which most results now carry instead of the page's address.
 * They are never fetched as they are; openHidden() below asks the search service for the address behind one.
 * @param {string} u
 */
const isGoogleWrapper = (u) => /^https?:\/\/(www\.)?google\.[a-z.]+\/(url|goto)\b/i.test(u);

/** Hidden results opened per search, and how long to wait before asking (the service says "send this link again" when asked at once). */
const MAX_HIDDEN = 2;
const HIDDEN_WAIT_S = 5;
const HIDDEN_WAIT_MAX_S = 8;
/** After this many hidden links in a row that would not open, no more are tried in this process: each costs seconds of waiting. */
const MAX_HIDDEN_FAILURES = 6;
let hiddenFailures = 0;
/** Pages kept in this process whose address Google had hidden (printed with the run's skip counts). */
let hiddenOpened = 0;

/** True for a result on the site searched. A hidden one is judged by the address Google shows for it. @param {SerpRow} r @param {(link: string) => boolean} onSite */
const rowOnSite = (r, onSite) => onSite(isGoogleWrapper(r.link) ? String(r.crumb || '').split(' ')[0] : r.link);

/**
 * The page address behind one of Google's redirect links, through ScrapingDog's google_goto endpoint (it costs no credits,
 * measured 2026-12-28), or null. Asked at most twice, after the wait the search answer asked for. Ported idea from Broadway
 * Scorecard (BRO-8721, BRO-8829), which follows the links itself; that fails from GitHub's servers, this does not.
 * @param {SerpRow} row
 * @returns {Promise<string | null>}
 */
async function openHidden({ link, waitS = HIDDEN_WAIT_S }) {
  try {
    for (let tries = 0; tries < 2; tries++) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(waitS, HIDDEN_WAIT_MAX_S) * 1000));
      const res = await fetch(
        `https://api.scrapingdog.com/google_goto?${new URLSearchParams({ api_key: process.env.SCRAPINGDOG_API_KEY || '', url: link })}`,
        { signal: AbortSignal.timeout(10_000) },
      );
      const url = res.ok ? (await res.json())?.url : null;
      if (typeof url === 'string' && /^https?:\/\//.test(url) && !isGoogleWrapper(url)) {
        hiddenFailures = 0;
        return url;
      }
    }
  } catch {
    /* the message is dropped on purpose: the request URL carries the API key */
  }
  hiddenFailures++;
  return null;
}

/**
 * The hidden results of a search that name the product, with their real addresses. Only asked when the readable results gave
 * nothing, so an ordinary search costs no extra time. A result Google lists on another site, or dates before launch, is left
 * alone, and titles that say "review" are opened first. The wait counts once against the run's search time.
 * @param {SerpRow[]} results
 * @param {{id: string, name: string, brand: string, releaseDate?: string}} product
 * @param {(link: string) => boolean} onSite
 */
async function openNamedHidden(results, product, onSite) {
  const earliest = earliestDate(product);
  const isReview = (/** @type {SerpRow} */ r) => Number(/review/i.test(r.title));
  const named = results
    .filter((r) => isGoogleWrapper(r.link) && matchProduct(r.title, [product]) && rowOnSite(r, onSite))
    .filter((r) => !(earliest && r.date && r.date < earliest))
    .sort((a, b) => isReview(b) - isReview(a))
    .slice(0, MAX_HIDDEN);
  if (!named.length || hiddenFailures >= MAX_HIDDEN_FAILURES || !serpTimeLeft()) return [];
  const started = Date.now();
  const opened = await Promise.all(
    named.map(async (r) => ({ link: (await openHidden(r)) || '', title: r.title, date: r.date })),
  );
  recordSerpTime(Date.now() - started);
  return opened.filter((r) => r.link);
}

/**
 * One Google result. `crumb` ("https://www.cnet.com › tech") and `waitS` are kept only for a hidden one (see isGoogleWrapper).
 * @typedef {{link: string, title: string, date?: string, crumb?: string, waitS?: number}} SerpRow
 */

/**
 * Google results for a query: [{link, title, date}] (date as YYYY-MM-DD, '' when Google gave none), or null when the search could not be made (no key, cap spent, or an error).
 * The search service sometimes ignores the site: operator and answers with other sites (YouTube, Facebook). Such an answer is
 * returned but not cached, so asking again can get a real one.
 * @param {string} query
 * @param {number} limit searches allowed in this run (see takeSerpRequest)
 * @param {(link: string) => boolean} [onSite] true for a result on the site searched; an answer with none is not cached
 * @returns {Promise<SerpRow[] | null>} hidden results are included, with Google's redirect as their link: no caller's onSite or
 *   outletFor accepts google.com, so they are only ever used through openNamedHidden
 */
async function serpSearch(query, limit, onSite = () => true) {
  try {
    return JSON.parse(fs.readFileSync(cacheFile(query), 'utf8'));
  } catch {
    /* not cached */
  }
  if (!available() || !takeSerpRequest(limit)) return null;
  const started = Date.now();
  try {
    const res = await fetch(
      `https://api.scrapingdog.com/google?${new URLSearchParams({ api_key: process.env.SCRAPINGDOG_API_KEY || '', query, results: '10' })}`,
      { signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS) },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (body?.success === false) throw new Error('search refused');
    /** @type {{link?: unknown, title?: unknown, date?: unknown, displayed_link?: unknown, retry_after_seconds?: unknown}[]} */
    const organic = Array.isArray(body?.organic_results) ? body.organic_results : [];
    const found = organic
      .filter((r) => typeof r.link === 'string')
      .map((r) => ({
        link: String(r.link),
        title: typeof r.title === 'string' ? r.title : '',
        date: serpDate(r.date),
        ...(isGoogleWrapper(String(r.link)) && {
          crumb: String(r.displayed_link || ''),
          waitS: typeof r.retry_after_seconds === 'number' ? r.retry_after_seconds : HIDDEN_WAIT_S,
        }),
      }));
    failures = 0;
    if (found.some((r) => rowOnSite(r, onSite))) {
      fs.mkdirSync(path.dirname(cacheFile(query)), { recursive: true });
      fs.writeFileSync(cacheFile(query), JSON.stringify(found));
    }
    return found;
  } catch {
    failures++; // the message is dropped on purpose: the request URL carries the API key
    return null;
  } finally {
    recordSerpTime(Date.now() - started);
  }
}

/** Index, tag, author and search pages are lists, never the review. @param {string} u */
function isListingUrl(u) {
  try {
    const { pathname } = new URL(u);
    return (
      pathname.replace(/\/+$/, '') === '' ||
      /\/(tag|tags|category|categories|topic|topics|author|authors|search|page|archive|forums?|threads)\//i.test(
        pathname + '/',
      )
    );
  } catch {
    return true;
  }
}

/**
 * The results worth reading for one product on one outlet, best first. A result whose title (or address) names a sibling of the
 * product ("Pixel 10a" for the Pixel 10) is dropped before it costs a page fetch; one that names the product and says "review"
 * ranks first. A title that names no product at all is kept, below those, for the page checks to judge. A result Google dates
 * more than LAUNCH_GRACE_DAYS before the product's releaseDate (a review of an earlier model, or the announcement) is dropped too:
 * buildReview would reject the page on its date anyway. A result without a date is kept.
 * @param {{link: string, title: string, date?: string}[]} results
 * @param {{id: string, name: string, brand: string, releaseDate?: string}} product
 * @param {{id: string}} outlet the outlet searched
 * @param {{id: string, domain: string, altDomains?: string[]}[]} outlets
 * @param {{id: string, name: string, brand: string}[]} [others] other products on the site: a result about one of them is dropped
 * @param {{requireNamed?: boolean}} [opts] keep only results whose title or address names the product (for a loose search,
 *   whose other results are anything the outlet ever wrote with those words)
 */
function pickResults(results, product, outlet, outlets, others = [], { requireNamed = false } = {}) {
  const rest = others.filter((p) => p.id !== product.id);
  // The product with its last model word dropped ("Galaxy S26" for the Galaxy S26 Ultra): a result naming that, and not the
  // product, is about the smaller sibling even when the site does not carry it.
  const words = product.name.trim().split(/\s+/);
  const last = (words[words.length - 1] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const shorter =
    words.length > 2 && MODEL_WORD.test(last) && !/^\d+$/.test(last)
      ? [{ id: `${product.id}~base`, name: words.slice(0, -1).join(' '), brand: product.brand }]
      : [];
  const seen = new Set();
  const earliest = earliestDate(product);
  return results
    .filter((r) => {
      const early = !!(earliest && r.date && r.date < earliest && outletFor(r.link, outlets)?.id === outlet.id);
      if (early) datedBeforeLaunch++;
      return !early;
    })
    .map((r) => {
      const slug = (() => {
        try {
          return decodeURIComponent(new URL(r.link).pathname).replace(/[-_/.]+/g, ' ');
        } catch {
          return '';
        }
      })();
      const fields = [r.title, slug].filter(Boolean);
      const sibling =
        fields.some((f) => mentionsSibling(f, product)) && !fields.some((f) => matchProduct(f, [product]));
      const named = fields.some((f) => matchProduct(f, [product]));
      // "Galaxy S26 review" for the Galaxy S26 Ultra: the result is about another product the site has.
      const another = !named && fields.some((f) => matchProduct(f, rest) || matchProduct(f, shorter));
      const score = (named ? 2 : 0) + (/review/i.test(`${r.title} ${slug}`) ? 1 : 0) - (sibling || another ? 10 : 0);
      return { link: r.link, score: requireNamed && !named ? -1 : score };
    })
    .filter((r) => r.score >= 0 && outletFor(r.link, outlets)?.id === outlet.id && !isListingUrl(r.link))
    .filter((r) => (seen.has(r.link) ? false : (seen.add(r.link), true)))
    .sort((a, b) => b.score - a.score)
    .slice(0, PER_OUTLET)
    .map((r) => r.link);
}

/** Words that say what a product is, not which one: a store page may leave them out. */
const GENERIC_WORD = /^(oled|qled|led|tv|4k|8k|uhd|the)$/;
/** Words that make a title another model, an accessory or a comparison when the product's own name does not have them. */
const OTHER_MODEL_WORD =
  /^(i{2,3}|iv|vi{0,3}|ix|x|mark|mk|gen|classic|pro|max|plus|ultra|mini|lite|air|fe|se|edge|fold|flip|case|cover|band|strap|charger|remote|stand|refurbished|renewed|vs|manual|support)$/;
/** Pages on a brand's site that are not the product's own page. */
const NOT_PRODUCT_PAGE =
  /\/(support|help|manuals?|downloads?|newsroom|news|press|blog|community|compare|[^/]*accessor(y|ies)|explore|business)(\/|$)/i;
const NOT_PRODUCT_HOST = /^(support|help|discussions?|forums?|community|news|newsroom|press|blog|business)\./i;
/** A country or region section other than the US ("/ca_en/", "/uk/", "/en-gb/", "/levant/"). */
const OTHER_COUNTRY =
  /^\/(?!us\b|en\b(?![-_](?!us))|en[-_]us\b)([a-z]{2}|[a-z]{2}[-_][a-z]{2}|(levant|africa|latin|global|gulf|asia|europe|mena)([-_][a-z]{2})?)(\/|$)/i;
/** The same as a subdomain ("ca-fr.tcl.com"), which "lg.com" is not. */
const OTHER_COUNTRY_HOST = /^(?!us\.|en\.|en[-_]us\.)([a-z]{2}|[a-z]{2}[-_][a-z]{2})\.[^.]+\./i;

/**
 * The first Google result that is a product's own page on its brand's site, or null: right site, US section, and a title that
 * has every word of the model name, no word that makes it another model, and no other year. Strict on purpose: a missed page
 * only means the next way of looking is tried.
 * @param {{link: string, title: string}[]} results
 * @param {{name: string, brand: string, releaseDate?: string}} product
 * @param {(link: string) => boolean} onSite
 */
function pickBrandPage(results, product, onSite) {
  const split = (/** @type {string} */ s) =>
    s
      .toLowerCase()
      .replace(/\+/g, ' plus')
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  const wanted = split(searchName(product.name)).filter((w) => !GENERIC_WORD.test(w));
  if (!wanted.length) return null;
  const year = (product.releaseDate || '').slice(0, 4);
  const hit = results.find((r) => {
    // A hidden link is on google.com, which is also Google's own brand site.
    if (isGoogleWrapper(r.link) || !onSite(r.link) || isListingUrl(r.link)) return false;
    const { hostname, pathname } = new URL(r.link);
    if (NOT_PRODUCT_HOST.test(hostname) || OTHER_COUNTRY_HOST.test(hostname)) return false;
    if (NOT_PRODUCT_PAGE.test(pathname) || OTHER_COUNTRY.test(pathname)) return false;
    const title = split(r.title);
    const years = title.filter((w) => /^20[12]\d$/.test(w));
    if (year && years.length && !years.includes(year)) return false;
    return (
      wanted.every((w) => title.includes(w)) && !title.some((w) => OTHER_MODEL_WORD.test(w) && !wanted.includes(w))
    );
  });
  if (!hit) return null;
  const u = new URL(hit.link);
  u.searchParams.delete('srsltid'); // Google Shopping's tracking tag
  return u.toString();
}

/**
 * Review URLs for a product, searching outlets in `rank` order (the caller puts the ones that review this kind of product most
 * often first) until `maxQueries` searches have been made for it. One outlet takes 1 to 3 searches (see below); answers from the
 * cache are free and not counted.
 * @param {{id: string, name: string, brand: string, releaseDate?: string}} product
 * @param {{id: string, name: string, tier: number, domain: string, altDomains?: string[]}[]} outlets every known outlet
 * @param {object} o
 * @param {Set<string>} o.skip outlet ids that already have a review of the product
 * @param {number} o.maxTier only outlets of this tier or better are searched (2 = the major outlets)
 * @param {number} o.maxQueries searches for this product
 * @param {number} o.runLimit searches allowed in the whole run
 * @param {(o: {id: string, tier: number}) => number} [o.rank] lower first; defaults to the tier
 * @param {{id: string, name: string, brand: string}[]} [o.others] every product on the site (see pickResults)
 * @returns {Promise<{urls: string[], searchedIds: string[], failed: number, capped: boolean}>}
 */
async function findByOutletSearch(
  product,
  outlets,
  { skip, maxTier, maxQueries, runLimit, rank = (o) => o.tier, others = [] },
) {
  const phrase = searchName(product.name);
  // An outlet no service can read is not searched: its pages would only be skipped as blocked.
  const todo = outlets
    .filter((o) => !skip.has(o.id) && o.tier <= maxTier && !unreadableHost(`https://${o.domain}/`))
    .sort((a, b) => rank(a) - rank(b));
  const startedAt = readUsage().serp;
  const spent = () => readUsage().serp - startedAt;
  /** @type {string[]} */
  const urls = [];
  /** @type {string[]} */
  const searchedIds = [];
  let failed = 0;
  let capped = false;
  for (const outlet of todo) {
    if (!available() || spent() >= maxQueries) break;
    // The run's searches (or search time) are spent: the rest of the outlets would only be counted as failures (and were, until
    // 2026-12-12).
    if (!serpBudgetLeft(runLimit)) {
      capped = true;
      break;
    }
    const onSite = (/** @type {string} */ u) => outletFor(u, outlets)?.id === outlet.id;
    // Titles with "review" in them first: that puts the outlet's review above its news, deals and how-to pages. The service
    // sometimes ignores site: (an answer with nothing from the outlet), so that question is asked once more. When it still gives
    // nothing usable (the outlet names the product differently), one looser search without the exact phrase.
    const strict = `site:${outlet.domain} "${phrase}" intitle:review`;
    /** One search, unless this product has had its share (a cached answer is free, so it is always looked up). @param {string} q */
    const ask = (q) => serpSearch(q, spent() >= maxQueries ? 0 : runLimit, onSite);
    let results = await ask(strict);
    // A repeat that could not be made (the limit is reached) leaves the first answer standing.
    if (results && !results.some((r) => rowOnSite(r, onSite))) results = (await ask(strict)) || results;
    let picks = results ? pickResults(results, product, outlet, outlets, others) : [];
    // The review may be there behind a hidden link. The address it opens to passes the same picking rules as any other.
    /** @param {SerpRow[]} rows */
    const pickHidden = async (rows) => {
      const found = pickResults(await openNamedHidden(rows, product, onSite), product, outlet, outlets, others, {
        requireNamed: true,
      });
      hiddenOpened += found.length;
      return found;
    };
    if (results && !picks.length) picks = await pickHidden(results);
    // An outlet counts as searched only when every search it needed was made: one cut short by a cap is tried again by a
    // later, wider pass.
    let complete = !!results;
    if (results && !picks.length) {
      const loose = await ask(`site:${outlet.domain} ${phrase} review`);
      if (loose) {
        picks = pickResults(loose, product, outlet, outlets, others, { requireNamed: true });
        if (!picks.length) picks = await pickHidden(loose);
      } else complete = false;
    }
    if (!results) failed++;
    if (complete) searchedIds.push(outlet.id);
    urls.push(...picks);
  }
  return { urls, searchedIds, failed, capped };
}

module.exports = {
  pickBrandPage,
  findByOutletSearch,
  pickResults,
  searchName,
  serpSearch,
  serpDate,
  isListingUrl,
  isGoogleWrapper,
  available,
  LAUNCH_GRACE_DAYS,
  datedBeforeLaunchCount: () => datedBeforeLaunch,
  hiddenOpenedCount: () => hiddenOpened,
};
