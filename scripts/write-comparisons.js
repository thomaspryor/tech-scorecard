#!/usr/bin/env node
// Writes the "Which should you get" paragraph and "Key differences" list for every /compare/ page into
// data/comparisons.json. OpenAI writes from the site's own verified data only (each product's critics' take, loved,
// gripes, specs and review quotes); Gemini then checks every claim against the same facts. Copy that fails the check
// twice is not saved, and the page shows without it. An entry is rewritten only when its inputs change (`hash`).
// Run by scripts/refresh-pipeline.sh; by hand: node scripts/write-comparisons.js [--only=<slug>,...] [--dry-run]
// Needs OPENAI_API_KEY and GEMINI_API_KEY.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR, loadData, loadCategories } = require('./lib/data-files');
const { liveCategories } = require('./lib/backfill');
const { buildMatchups } = require('./lib/matchups');
const { openaiText, geminiText, parseJsonReply } = require('./lib/models');
const { copyProblem } = require('./lib/copy-voice');

const FILE = path.join(DATA_DIR, 'comparisons.json');
const KEEP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'config', 'compare-slugs.json'), 'utf8'));
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const ONLY = typeof args.only === 'string' ? new Set(args.only.split(',')) : null;
const TODAY = new Date().toISOString().slice(0, 10);
const CONCURRENCY = 4;

/** @typedef {import('../src/lib/data-types').Product} Product */
/** @typedef {import('../src/lib/data-types').Review} Review */
/** @typedef {import('../src/lib/data-types').Outlet} Outlet */
/** @typedef {Product & {reviews: (Review & {outlet: Outlet})[]}} Joined */
/** @typedef {{hash: string, written: string, whichToGet: string, differences: string[]}} Copy */

/** The facts about one product the copy may use. @param {Joined} p */
function productFacts(p) {
  const quotes = p.reviews
    .map(
      (r) =>
        `- ${r.outlet.name} (${r.score}/100): "${r.excerpt}"${r.scoreReason ? ` [why this score: ${r.scoreReason}]` : ''}`,
    )
    .join('\n');
  return `## ${p.name}
Launch price: $${p.launchPrice}. Released ${p.releaseDate}. ${p.reviews.length} reviews.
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
  return `${productFacts(m.a)}

${productFacts(m.b)}

## Outlets that reviewed both (their scores out of 100)
${h2h}`;
}

const RULES = `Use ONLY facts stated below. Never add a spec, price, feature or claim that is not there, and never use outside knowledge. Name an outlet when a point comes from one review. Plain words, short sentences. No em dashes. No "not X but Y" phrasing, no hype words. Never use: truly, genuinely, delve, robust, leverage, unlock, tapestry, realm, deep dive, moreover, furthermore, additionally, serves as, worth noting, "it's not just".`;

/** @param {ReturnType<typeof buildMatchups<Joined>>[number]} m @param {string} facts @param {string} fix */
function writePrompt(m, facts, fix) {
  const angle =
    m.kind === 'generations'
      ? `The ${m.b.name} is the newer model. Answer what an owner of the ${m.a.name}, or someone choosing between the two, needs to know: what changed and whether critics think it is worth the move.`
      : `Answer what someone choosing between these two needs to know: which one critics favour, and who each one suits better.`;
  return `You write the "Which should you get" section of a page comparing the ${m.a.name} and the ${m.b.name}, for shoppers who searched "${m.a.name} vs ${m.b.name}". ${angle}
${RULES}${fix}
Return JSON: {"whichToGet": "2-3 sentences, under 70 words in all. Lead with the answer. Say each point once. Name at most two outlets.", "differences": ["3-4 short lines, each one concrete difference between the two (camera, battery, price, size, a feature), each under 110 characters"]}

${facts}`;
}

/** @param {Copy | {whichToGet: string, differences: string[]}} c @param {string} facts */
function checkPrompt(c, facts) {
  return `Check this copy against the facts below. A claim is supported only if the facts state it (a quote, a spec, a loved or gripe line, a score, a price or a date). Flag anything unsupported, overstated, or that gets a number, name or direction wrong.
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

/**
 * Writes and checks one matchup's copy. Null when it could not be written or did not pass the check twice.
 * @param {ReturnType<typeof buildMatchups<Joined>>[number]} m
 * @param {string} facts
 * @returns {Promise<{whichToGet: string, differences: string[]} | null>}
 */
async function writeOne(m, facts) {
  let fix = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const c = parseJsonReply(await openaiText(writePrompt(m, facts, fix)));
    const shape = shapeProblems(c);
    if (shape.length) {
      fix = ` Your last answer broke these rules, fix them: ${shape.join('; ')}.`;
      continue;
    }
    const verdict = parseJsonReply(await geminiText(checkPrompt(c, facts)));
    if (verdict && verdict.ok === true)
      return { whichToGet: c.whichToGet.trim(), differences: c.differences.map((/** @type {string} */ d) => d.trim()) };
    const problems = Array.isArray(verdict?.problems) ? verdict.problems.map(String) : ['the check did not answer'];
    console.log(
      `  ${m.slug}: check found ${problems.length} problem(s)${attempt ? ', not saved' : ', writing again'}: ${problems.join(' | ').slice(0, 300)}`,
    );
    fix = ` A fact check of your last answer found these problems; remove or correct each one: ${problems.join('; ')}.`;
  }
  return null;
}

async function main() {
  const { products, reviews, outlets } = loadData();
  const outletById = new Map(outlets.map((o) => [o.id, o]));
  const live = liveCategories(products, reviews, loadCategories());
  /** @type {Joined[]} */
  const joined = products
    .filter((p) => live.has(p.category))
    .map((p) => ({
      ...p,
      reviews: reviews
        .filter((r) => r.productId === p.id)
        .map((r) => ({ ...r, outlet: /** @type {Outlet} */ (outletById.get(r.outletId)) })),
    }));
  const matchups = buildMatchups(joined, KEEP.slugs);
  /** @type {Record<string, Copy>} */
  const saved = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
  /** @type {Record<string, Copy>} */
  const next = {};
  const todo = [];
  for (const m of matchups) {
    const facts = factsFor(m);
    const hash = crypto.createHash('sha256').update(facts).digest('hex').slice(0, 16);
    if (saved[m.slug] && (saved[m.slug].hash === hash || (ONLY && !ONLY.has(m.slug)))) next[m.slug] = saved[m.slug];
    else if (!ONLY || ONLY.has(m.slug)) todo.push({ m, facts, hash });
  }
  console.log(`comparisons: ${matchups.length} pages, ${todo.length} to write`);
  let written = 0;
  let failed = 0;
  for (let i = 0; i < todo.length; i += CONCURRENCY) {
    await Promise.all(
      todo.slice(i, i + CONCURRENCY).map(async ({ m, facts, hash }) => {
        try {
          const c = await writeOne(m, facts);
          if (c) {
            next[m.slug] = { hash, written: TODAY, ...c };
            written++;
          } else failed++;
        } catch (e) {
          // An API error keeps the old copy (if any) for a page whose facts changed, rather than dropping it.
          if (saved[m.slug]) next[m.slug] = saved[m.slug];
          failed++;
          console.log(`  ${m.slug}: ${String(/** @type {Error} */ (e).message).slice(0, 160)}`);
        }
      }),
    );
  }
  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
  if (!args['dry-run']) fs.writeFileSync(FILE, JSON.stringify(sorted, null, 2) + '\n');
  console.log(`comparisons: ${written} written, ${failed} not written (those pages show without the section)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
