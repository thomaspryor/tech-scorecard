#!/usr/bin/env node
// Writes the "Which should you get" paragraph and "Key differences" list for every /compare/ page into
// data/comparisons.json. OpenAI writes from the site's own verified data only (each product's critics' take, loved,
// gripes, specs and review quotes); Gemini then checks every claim against the same facts. Copy that fails the check
// three times is not saved: a new page waits until its copy passes, and a published page keeps its last checked copy. An entry is rewritten only when its inputs change (`hash`).
// Run by scripts/refresh-pipeline.sh; by hand: node scripts/write-comparisons.js [--only=<slug>,...] [--dry-run]
// Needs OPENAI_API_KEY and GEMINI_API_KEY.
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./lib/data-files');
const { criticScore: exactScore, loadJoined, updateCopyFile } = require('./lib/checked-copy');
const { buildMatchups } = require('./lib/matchups');
const { copyProblem } = require('./lib/copy-voice');
const { NEW_PAGES_PAUSED } = require('./lib/new-pages');

const FILE = path.join(DATA_DIR, 'comparisons.json');
/** Part of every hash: bump it when the prompts or rules change, so every page is written again under the new ones. */
const PROMPT_VERSION = 2;
/** Scores this close count as a tie, as on the page (TIE_WITHIN in src/lib/compare.ts). */
const TIE_WITHIN = 2;

/** The critic score as the site shows it, rounded. @param {Joined} p */
const criticScore = (p) => Math.round(exactScore(p));

/** @typedef {import('./lib/checked-copy').Joined} Joined */
/** @typedef {{whichToGet: string, differences: string[]}} Copy */

/** The facts about one product the copy may use. @param {Joined} p */
function productFacts(p) {
  const quotes = p.reviews
    .map(
      (r) =>
        `- ${r.outlet.name} (${r.score}/100): "${r.excerpt}"${r.scoreReason ? ` [why this score: ${r.scoreReason}]` : ''}`,
    )
    .join('\n');
  return `## ${p.name}
Critic score (the site's weighted average of all its reviews): ${criticScore(p)}/100 from ${p.reviews.length} reviews.
Launch price: $${p.launchPrice}. Released ${p.releaseDate}.
Critics' take: ${p.criticsTake}
Loved: ${p.loved.join('; ')}
Gripes: ${p.gripes.join('; ')}
Specs: ${p.specs.map((s) => `${s.label}: ${s.value}`).join('; ')}
Review quotes:
${quotes}`;
}

/**
 * Everything the copy is written from, as one text. Its hash decides when the copy is written again.
 * @param {ReturnType<typeof buildMatchups<Joined>>[number]} m
 */
function factsFor(m) {
  const h2h = m.shared
    .map((s) => `- ${s.a.outlet.name}: ${m.a.name} ${s.a.score}, ${m.b.name} ${s.b.score}`)
    .join('\n');
  const aWins = m.shared.filter((s) => s.a.score > s.b.score).length;
  const bWins = m.shared.filter((s) => s.b.score > s.a.score).length;
  const sa = criticScore(m.a);
  const sb = criticScore(m.b);
  const lead =
    Math.abs(sa - sb) <= TIE_WITHIN
      ? `Overall, critics rate them about the same (${m.a.name} ${sa}, ${m.b.name} ${sb}).`
      : `Overall, critics rate the ${sa > sb ? m.a.name : m.b.name} higher (${m.a.name} ${sa}, ${m.b.name} ${sb}).`;
  return `${lead} Of ${m.shared.length} outlets that reviewed both, ${aWins} scored the ${m.a.name} higher, ${bWins} the ${m.b.name}, ${m.shared.length - aWins - bWins} tied.

${productFacts(m.a)}

${productFacts(m.b)}

## Outlets that reviewed both (their scores out of 100)
${h2h}`;
}

const RULES = `Use ONLY facts stated below. Never add a spec, price, feature or claim that is not there, and never use outside knowledge. Name an outlet when a point comes from one review. Never state that one product lacks a feature, or set one product's feature against the other in a way that says the other lacks it, unless the facts say so about that product; saying what critics praised on one product is fine. A Key differences line compares values the facts give for both products (price, weight, battery, a spec), never a feature listed for only one. Copy prices exactly as given. Which one critics favor overall must match the first line of the facts. US spelling. Write prices with commas ($1,299.99). Plain words, short sentences. No em dashes. No "not X but Y" phrasing, no hype words. Never use: truly, genuinely, delve, robust, leverage, unlock, tapestry, realm, deep dive, moreover, furthermore, additionally, serves as, worth noting, "it's not just".`;

/** @param {ReturnType<typeof buildMatchups<Joined>>[number]} m @param {string} facts @param {string} fix */
function writePrompt(m, facts, fix) {
  const angle =
    m.kind === 'generations'
      ? `The ${m.b.name} is the newer model. Answer what an owner of the ${m.a.name}, or someone choosing between the two, needs to know: what changed and whether critics think it is worth the move.`
      : `Answer what someone choosing between these two needs to know: which one critics favor, and who each one suits better.`;
  return `You write the "Which should you get" section of a page comparing the ${m.a.name} and the ${m.b.name}, for shoppers who searched "${m.a.name} vs ${m.b.name}". ${angle}
${RULES}${fix}
Return JSON: {"whichToGet": "2-3 sentences, under 70 words in all. Lead with the answer. Say each point once. Name at most two outlets.", "differences": ["3-4 short lines, each one concrete difference between the two (camera, battery, price, size, a feature), each under 110 characters"]}

${facts}`;
}

/** @param {Copy} c @param {string} facts */
function checkPrompt(c, facts) {
  return `Check this copy against the facts below. A claim is supported only if the facts state it (a quote, a spec, a loved or gripe line, a score, a price or a date). Flag anything unsupported, overstated, or that gets a number, name or direction wrong. Also flag: a statement that one product lacks a feature (said outright, with words like only or lacks, or by a Key differences line that gives a feature for one product and nothing for the other) unless the facts say it lacks it; and any statement of which one critics favor that disagrees with the first line of the facts. Saying critics praised a feature on one product is not a claim about the other. Do not flag wording that fairly paraphrases a quote.
Return JSON: {"ok": true or false, "problems": ["each unsupported or wrong claim, quoted, with why"]}

COPY:
${JSON.stringify({ whichToGet: c.whichToGet, differences: c.differences }, null, 2)}

FACTS:
${facts}`;
}

/** Shape and voice problems in a model's copy. @param {any} c @returns {string[]} */
function shapeProblems(c) {
  if (!c || typeof c.whichToGet !== 'string' || !c.whichToGet.trim()) return ['whichToGet is missing'];
  if (!Array.isArray(c.differences) || c.differences.length < 2 || c.differences.length > 5)
    return ['differences must be 2 to 5 lines'];
  if (!c.differences.every((/** @type {unknown} */ d) => typeof d === 'string' && d.trim()))
    return ['empty difference line'];
  return [c.whichToGet, ...c.differences]
    .map((t) => (copyProblem(t) ? `${copyProblem(t)}: ${t.slice(0, 80)}` : null))
    .filter((x) => x != null);
}

async function main() {
  const saved = fs.existsSync(FILE) ? Object.keys(JSON.parse(fs.readFileSync(FILE, 'utf8'))) : [];
  // Every page that has copy has been published, so it is kept (see scripts/lib/matchups.js). A page is published only once
  // it has copy, so writing none for new pairs is what pauses new pages.
  const matchups = buildMatchups(loadJoined(), saved).filter((m) => !NEW_PAGES_PAUSED || saved.includes(m.slug));
  await updateCopyFile({
    label: 'comparisons',
    file: FILE,
    promptVersion: PROMPT_VERSION,
    timeBudgetMs: 20 * 60_000,
    jobs: matchups.map((m) => {
      const facts = factsFor(m);
      return {
        slug: m.slug,
        facts,
        writePrompt: (/** @type {string} */ fix) => writePrompt(m, facts, fix),
        checkPrompt: (/** @type {Copy} */ c) => checkPrompt(c, facts),
        problems: shapeProblems,
        pick: (/** @type {Copy} */ c) => ({
          whichToGet: c.whichToGet.trim(),
          differences: c.differences.map((d) => d.trim()),
        }),
      };
    }),
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
