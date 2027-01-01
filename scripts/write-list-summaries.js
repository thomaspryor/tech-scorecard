#!/usr/bin/env node
// Writes the short summary at the top of every /best/<slug>/ list (what to pick and why) into data/list-summaries.json.
// OpenAI writes from the verified product data only; Gemini checks every claim (scripts/lib/checked-copy.js). A list
// without checked copy shows no summary. Scores, review counts and rank are left out on purpose: the page prints those live, and
// a summary that quoted them would go wrong, and be written again, every time a review arrives.
// Run by scripts/refresh-pipeline.sh; by hand: node scripts/write-list-summaries.js [--only=<slug>,...] [--dry-run]
// Needs OPENAI_API_KEY and GEMINI_API_KEY.
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./lib/data-files');
const { criticScore, loadJoined, updateCopyFile } = require('./lib/checked-copy');
const { cardCopyProblem } = require('./lib/copy-voice');
const { buildRoundups } = require('./lib/roundups');
const { NEW_PAGES_PAUSED } = require('./lib/new-pages');

/** MIN_REVIEWS_FOR_TOP_LISTS in src/config/scoring.ts; test/list-summaries.test.ts checks that the lists come out equal. */
const MIN_REVIEWS = 5;
/** Products the writer is told about, best first. The summary is about what to pick, so the tail of a long list is left out. */
const TOP = 8;
/** The prompt asks for 40 to 60; the model often runs over, and a little over is fine. */
const MAX_WORDS = 85;
const PROMPT_VERSION = 3;
/**
 * Every price reads "($499 at launch)"; the model garbles looser wording ("the launched at $499 price", "at ($99 at launch)").
 * @param {string} s
 */
const badPrice = (s) =>
  s.match(/\bat \(\$/) ?? s.replace(/\(\$\d[\d,]*(\.\d\d)? at launch\)/g, '').match(/.{0,15}\$.{0,15}/);

/** @typedef {import('./lib/checked-copy').Joined} Joined */
/** @typedef {import('./lib/roundups').Roundup<Joined>} List */

/** The lists the site publishes, with their products best first, as src/lib/roundups.ts builds them. @returns {List[]} */
function lists() {
  const keep = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'roundup-slugs.json'), 'utf8')).slugs;
  const ranked = loadJoined()
    .filter((p) => p.reviews.length >= MIN_REVIEWS)
    .sort((a, b) => criticScore(b) - criticScore(a));
  return buildRoundups(ranked, keep, { onlyKept: NEW_PAGES_PAUSED });
}

/**
 * Which phone a product needs. Reviews often take it for granted, so the card data may not say it, and "most people should
 * get the Pixel Watch" is wrong for anyone with an iPhone.
 * @param {string} name
 */
function phoneNote(name) {
  if (/Apple Watch/.test(name)) return 'Works only with an iPhone.';
  if (/Pixel Watch|Galaxy Watch/.test(name)) return 'Works only with Android phones, not with an iPhone.';
  if (/AirPods/.test(name)) return 'Several features need an iPhone.';
  return '';
}

/** @param {List} list */
function factsFor(list) {
  const products = list.products.slice(0, TOP).map(
    (p) => `## ${p.name}
Kind: ${p.category}. Launch price: ${p.launchPrice == null ? 'not known' : `$${p.launchPrice.toLocaleString('en-US')}`}. Released ${p.releaseDate}.${phoneNote(p.name) && ` Phone: ${phoneNote(p.name)}`}
Critics' take: ${p.criticsTake}
Loved: ${p.loved.join('; ')}
Gripes: ${p.gripes.join('; ')}`,
  );
  return `The list: best ${list.subject}. Its highest-rated products by critic score, best first:\n\n${products.join('\n\n')}`;
}

const RULES = `Use ONLY facts stated below, never outside knowledge. Present the strengths and drawbacks as what critics found, but write the word "critics" once or twice at most. Do not give scores, ratings, review counts, ranks or dates, and do not say which product is top rated, highest or best of all: the page shows that next to your text. When the facts give a product a "Phone:" note, say which phone it is for ("iPhone owners should get...", "on Android, ...") instead of recommending it to most people. Do not call a product the cheapest, lightest, newest or only one of anything, and never say a product lacks something unless the facts say so about that product. Write a product's name exactly as given (a "+" or a version number is part of it), though you may leave out the brand when it is clear. Copy prices exactly as given, always right after the product's name in the form "($499 at launch)", and never mention a price anywhere else. US spelling. Plain words, short sentences. No em dashes. No "not X but Y" phrasing, no hype words. Never use: truly, genuinely, delve, robust, leverage, unlock, tapestry, realm, deep dive, moreover, furthermore, additionally, serves as, worth noting, "it's not just".`;

/** @param {any} c @returns {string[]} */
function problems(c) {
  const s = c?.summary;
  if (typeof s !== 'string' || !s.trim()) return ['summary is missing'];
  const words = s.trim().split(/\s+/).length;
  const voice = cardCopyProblem(s);
  const price = badPrice(s);
  return [
    ...(words > MAX_WORDS ? [`summary is ${words} words; the limit is ${MAX_WORDS}`] : []),
    ...(price ? [`price wording "${price[0]}"; write each price only as "($499 at launch)" right after the name`] : []),
    ...(voice ? [`${voice}: ${s.slice(0, 80)}`] : []),
  ];
}

/** @param {List} list @returns {import('./lib/checked-copy').Job<{summary: string, products: string[]}>} */
function job(list) {
  const facts = factsFor(list);
  const top = list.products.slice(0, TOP);
  // Most brand and price lists mix kinds of device, where "most people should get the headphones, or the TV instead" is no advice.
  const mixed = new Set(top.map((p) => p.category)).size > 1;
  const ask = mixed
    ? `This list mixes kinds of device, and a shopper usually wants one kind. Give the pick for two or three of the kinds on the list and why, in the form "For phones, ...". One strength and at most one drawback per product. Never suggest one kind of device instead of another, and never name one product as the pick for most people overall.`
    : `Say which one or two suit most people and why, then who should pick a different one from the list and what they get for it (a lower price or one clear strength). One or two strengths and at most one drawback per product, two or three products in all.`;
  return {
    slug: list.slug,
    facts,
    problems,
    // The products it was written from: the site hides the summary if one leaves the list before a rewrite passes.
    pick: (c) => ({ summary: c.summary.trim(), products: top.map((p) => p.id) }),
    writePrompt: (
      fix,
    ) => `You write the short summary at the top of a page that ranks the best ${list.subject} by critic score, for a shopper deciding which one to buy. ${ask} Be specific: name a real strength, and a real drawback where it matters to the choice.
${RULES}${fix}
Return JSON: {"summary": "Three sentences of at most 20 words each, one product per sentence, 60 words at most in all. Start with the recommendation, not with the list. Write like a knowledgeable friend talking, in complete, natural sentences; do not stack up clauses."}
The tone to match (made-up products): "Most people should get the Aero 5 ($499 at launch), which critics like for its bright screen and two-day battery. If you want to spend less, the Aero 5 Lite ($299 at launch) keeps the battery life but has a weaker camera. Pick the Zoom X ($799 at launch) for its long zoom."

${facts}`,
    checkPrompt: (
      c,
    ) => `Check this copy against the facts below. A claim is supported only if the facts state it. Flag anything unsupported or overstated, a wrong price, name or product kind, a strength or drawback given to the wrong product, any score, rating, rank or review count, any claim that a product is the cheapest, lightest, newest, highest rated or only one of something, and any statement that a product lacks something the facts do not say it lacks, any product with a "Phone:" note that is recommended without saying which phone it is for, and any suggestion to buy one kind of device instead of a different kind. Recommendations are the writer's own advice, drawn from a list ranked by critic score: "most people", "the pick for phones" and advice to a kind of buyer need no statement in the facts, as long as the reasons given are in the facts. Flag a recommendation only when the facts give a serious reason most buyers should avoid it. Leaving out the brand is fine when it is clear which product is meant; "at launch" and "launched at" are both right for a launch price. Do not flag wording that fairly paraphrases the facts.
Return JSON: {"ok": true or false, "problems": ["each unsupported or wrong claim, quoted, with why"]}

COPY:
${c.summary}

FACTS:
${facts}`,
  };
}

module.exports = { lists, problems };

if (require.main === module)
  updateCopyFile({
    label: 'list summaries',
    file: path.join(DATA_DIR, 'list-summaries.json'),
    jobs: lists().map(job),
    promptVersion: PROMPT_VERSION,
    timeBudgetMs: 8 * 60_000,
  }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
