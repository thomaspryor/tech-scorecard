// Fetching review pages and turning their HTML into text. Shared by score-reviews.js and
// refresh.js; scripts/verify-quotes.py applies the same quote normalization in Python.
// Everything except `curl` is pure, so the tests cover it without the network.
const { execFile, execFileSync } = require('child_process');
const path = require('path');
const { looksBlocked } = require('./fetch-ladder');

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

/**
 * Run curl and return stdout. Page fetches only: model calls go through scripts/lib/models.js.
 * A failure reports only curl's exit code, never the command line.
 * @param {string[]} argv
 * @param {{input?: string, timeout?: number}} [opts] timeout in seconds
 */
function curl(argv, { input, timeout = 90 } = {}) {
  try {
    return execFileSync('curl', ['-sL', '-m', String(timeout), ...argv], {
      input,
      maxBuffer: 64 * 1024 * 1024,
      encoding: 'utf8',
    });
  } catch (e) {
    throw new Error(`curl exit ${/** @type {{status?: number}} */ (e).status}`);
  }
}

/** Plain request status codes that mean "the page is not there", which no paid service can fix. */
const GONE = new Set([400, 404, 410]);

/**
 * The HTML page at `url`. A plain request first; when the outlet refuses it (403, 429, a bot wall, an empty
 * shell) the page is read through the paid fetch services and the Internet Archive (scripts/lib/fetch-ladder.js,
 * run as scripts/fetch-page.js so this stays synchronous). Throws when nothing can read it, and straight away
 * for a page that does not exist. Set NO_FETCH_LADDER=1 to skip the fallback.
 * @param {string} url
 */
function fetchPage(url) {
  let html = '';
  let code = 0;
  try {
    const out = curl(['-A', UA, '-w', '\n%{http_code}', url], { timeout: 40 });
    const cut = out.lastIndexOf('\n');
    html = out.slice(0, cut);
    code = Number(out.slice(cut + 1));
  } catch {
    /* curl could not connect or timed out: the fallback may still read it */
  }
  if (code >= 200 && code < 300 && !looksBlocked(html)) return html;
  if (GONE.has(code)) throw new Error(`HTTP ${code}`);
  if (process.env.NO_FETCH_LADDER) throw new Error(`HTTP ${code || 'error'}`);
  try {
    return execFileSync(process.execPath, [path.join(__dirname, '..', 'fetch-page.js'), url], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 150_000,
    });
  } catch {
    throw new Error(`page not readable (HTTP ${code || 'error'}, and no fetch service could read it)`);
  }
}

/**
 * fetchPage without blocking, for fetching many feeds at once. Resolves to null when the page cannot be read.
 * @param {string} url
 * @param {number} [timeout] seconds
 * @returns {Promise<string | null>}
 */
const fetchPageAsync = (url, timeout = 30) =>
  new Promise((resolve) =>
    execFile(
      'curl',
      ['-sfL', '-m', String(timeout), '-A', UA, url],
      { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' },
      (err, out) => resolve(err ? null : out),
    ),
  );

/** Named entities review pages use beyond the quote and dash ones handled first. @type {Record<string, string>} */
const NAMED = {
  pound: '£',
  euro: '€',
  yen: '¥',
  cent: '¢',
  copy: '©',
  reg: '®',
  trade: '™',
  deg: '°',
  times: '×',
  divide: '÷',
  plusmn: '±',
  micro: 'µ',
  middot: '·',
  bull: '•',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
  sup2: '²',
  sup3: '³',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  ccedil: 'ç',
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  szlig: 'ß',
  shy: '',
  laquo: '«',
  raquo: '»',
};
/** Codes 128-159 mean their Windows-1252 characters, as Python's html.unescape reads them ("&#146;" is an apostrophe). */
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

/** A numeric entity's character, the way html.unescape reads it. @param {number} n @param {string} raw */
function fromCode(n, raw) {
  if (n >= 0x80 && n <= 0x9f) return CP1252[n - 0x80];
  if (n === 0 || (n >= 0xd800 && n <= 0xdfff) || n > 0x10ffff) return '\ufffd';
  try {
    return String.fromCodePoint(n);
  } catch {
    return raw;
  }
}

/**
 * HTML entities decoded, as verify-quotes.py does with Python's html.unescape, so both checks read a page the same way.
 * Dashes become hyphens and curly quotes straight ones; other numeric entities ("&#039;", "&#x2019;") and the common named
 * ones become their character. "&amp;" is decoded last, so "&amp;#039;" stays the text "&#039;" (no double decoding).
 * @param {string} s
 */
function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&#0*8217;|&rsquo;|&#x0*27;|&#0*39;|&apos;|&#0*8216;|&lsquo;/gi, "'")
    .replace(/&quot;|&#0*34;|&#0*8220;|&#0*8221;|&ldquo;|&rdquo;/gi, '"')
    .replace(/&#0*8211;|&ndash;/g, '-')
    .replace(/&#0*8212;|&mdash;/g, '-')
    .replace(/&hellip;/g, '\u2026')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&([a-z][a-z0-9]*);/gi, (raw, name) => NAMED[name.toLowerCase()] ?? raw)
    .replace(/&#(\d+);/g, (raw, n) => fromCode(Number(n), raw))
    .replace(/&#x([0-9a-f]+);/gi, (raw, h) => fromCode(parseInt(h, 16), raw))
    .replace(/&amp;/g, '&');
}

/**
 * Body text for quote checking, like verify-quotes.py: scripts and styles dropped, inline tags
 * removed (Pixel</a>'s stays one word), block tags turned into spaces.
 * @param {string} html
 */
function pageText(html) {
  const body = html
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?(p|div|br|li|h[1-6]|section|article|blockquote|figure|figcaption|td|tr)\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(body).replace(/\s+/g, ' ').trim();
}

/**
 * The article's paragraphs, for a model to read: navigation, footers and asides dropped, and
 * paragraphs of 40 characters or less (bylines, captions) skipped.
 * @param {string} html
 * @returns {string[]}
 */
function articleParagraphs(html) {
  const main = html.replace(/<(script|style|noscript|nav|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ');
  return [...main.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) =>
      decodeEntities(m[1].replace(/<[^>]+>/g, ''))
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((p) => p.length > 40);
}

/** Every page of a review: GSMArena splits reviews over ...p2.php to p9.php. @param {string} url */
function reviewPages(url) {
  const pages = [url];
  if (/gsmarena\.com/.test(url) && !/p\d+\.php$/.test(url))
    for (let n = 2; n <= 9; n++) pages.push(url.replace('.php', `p${n}.php`));
  return pages;
}

// Same normalization as scripts/verify-quotes.py, so a quote that passes here passes there.
/** @type {Record<string, string>} */
const QUOTES = { '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-' };
/** @param {string} s */
function normQuote(s) {
  let t = String(s).normalize('NFKC');
  for (const [a, b] of Object.entries(QUOTES)) t = t.split(a).join(b);
  // Asterisks are emphasis marks some outlets type around words (the5krunner's "*BUY* if you want..."), not words.
  return t.replace(/\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * True when `excerpt` appears word for word in `text` (final punctuation aside). `text` is pageText() output, already decoded;
 * the excerpt is decoded here, as verify-quotes.py unescapes both sides.
 * @param {string} text
 * @param {string} excerpt
 */
const containsQuote = (text, excerpt) =>
  normQuote(text).includes(normQuote(decodeEntities(excerpt)).replace(/[.!?…]+$/, ''));

/**
 * The excerpt as a whole sentence (ported idea from Broadway Scorecard BRO-9684, quotes cut off mid-sentence). A model sometimes
 * stops a quote where the reviewer's sentence goes on ("...makes it less appealing" before "despite being one of the most
 * powerful foldable phones around."). When the page continues the sentence right after the excerpt (a comma, or a space and a
 * lowercase word), the excerpt is extended through the page's own words to the sentence's end, when the end is found within
 * 400 characters and the whole sentence fits `maxWords` (45, the validator's excerpt limit). Otherwise the excerpt is returned
 * unchanged: a cut-off quote is better than dropping a verified review. The extension is copied from `text`, so the result still appears word for word on the page. An excerpt that ends
 * in punctuation, is followed by a new sentence or block (a byline, a capitalised heading), or is not found exactly is returned
 * unchanged.
 * @param {string} text pageText() output
 * @param {string} excerpt
 * @param {number} [maxWords]
 * @returns {string}
 */
function wholeSentence(text, excerpt, maxWords = 45) {
  const quote = excerpt.trim();
  if (/[.!?…"'”’)\]:;]$/.test(quote)) return quote;
  const at = text.indexOf(quote);
  if (at < 0) return quote;
  const rest = text.slice(at + quote.length);
  if (!/^(?:,|\s[a-z])/.test(rest)) return quote;
  // The sentence ends at . ! ? or … (with any closing quote mark) before a capital, a digit or the end, and never on an
  // abbreviation such as "vs." or "e.g.".
  const end = /(?<!\b(?:vs|e\.g|i\.e|etc|approx|Mr|Mrs|Ms|Dr))[.!?…]["'”’)]?(?=\s+["'“‘(]?[A-Z0-9$]|\s*$)/.exec(rest);
  if (!end || end.index > 400) return quote;
  const whole = quote + rest.slice(0, end.index + end[0].length);
  return whole.split(/\s+/).length <= maxWords ? whole : quote;
}

/**
 * A page's published date as YYYY-MM-DD. ISO dates are cut to the day; a written date such as GSMArena's
 * "17 July 2026" is read as UTC. Anything else is returned as it came, so the date check rejects it.
 * @param {string} s
 */
function isoDate(s) {
  const t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const ms = Date.parse(/Z|GMT|UTC|[+-]\d{2}:?\d{2}$/.test(t) ? t : `${t} UTC`);
  return Number.isNaN(ms) ? t.slice(0, 10) : new Date(ms).toISOString().slice(0, 10);
}

/**
 * Rating, critic and date from the page's own JSON-LD. Never guessed: a field the page does not
 * state is left out. `ambiguous` is set when the page carries two different ratings (a roundup, or a sidebar with another
 * product's review): the first one cannot be trusted to be this product's.
 * @param {string} html
 * @returns {{rating?: string, critic?: string, date?: string, ambiguous?: boolean}}
 */
function jsonLd(html) {
  /** @type {{rating?: string, critic?: string, date?: string, ambiguous?: boolean}} */
  const found = {};
  /** Every rating on the page as a share of its scale, so "4/5" and "8/10" count as one. @type {Set<string>} */
  const seen = new Set();
  /** @param {any} n */
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const rr = n.reviewRating || (n['@type'] === 'Rating' ? n : null);
    if (rr && rr.ratingValue != null) {
      const v = parseFloat(rr.ratingValue);
      const best = parseFloat(rr.bestRating ?? 5);
      if (Number.isFinite(v) && best > 0 && v <= best) {
        seen.add((v / best).toFixed(3));
        if (!found.rating) found.rating = `${v}/${best}`;
      }
    }
    const author = n.author;
    if (author && !found.critic) {
      const a = Array.isArray(author) ? author[0] : author;
      const name = typeof a === 'string' ? a : a?.name;
      if (name && name.length < 60) found.critic = name;
    }
    if (n.datePublished && !found.date) found.date = isoDate(String(n.datePublished));
    Object.values(n).forEach(walk);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1].trim()));
    } catch {
      /* malformed block */
    }
  }
  if (seen.size > 1) found.ambiguous = true;
  return found;
}

/** Hostname without "www.", or "" for an unparseable URL. @param {string} u */
function hostOf(u) {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

module.exports = {
  UA,
  curl,
  fetchPage,
  fetchPageAsync,
  decodeEntities,
  pageText,
  articleParagraphs,
  reviewPages,
  normQuote,
  containsQuote,
  wholeSentence,
  jsonLd,
  isoDate,
  hostOf,
};
