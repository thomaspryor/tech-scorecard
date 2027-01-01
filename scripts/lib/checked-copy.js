// Shared by the scripts that write on-page copy from the site's own data (write-comparisons.js, write-list-summaries.js):
// OpenAI writes from the facts, Gemini checks every claim against the same facts, and only copy that passes is saved.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadData, loadCategories } = require('./data-files');
const { liveCategories } = require('./backfill');
const { openaiText, geminiText, parseJsonReply } = require('./models');

const CONCURRENCY = 4;
/** Write-and-check rounds per page; each retry is told what the check found. */
const ATTEMPTS = 3;

/** TIER_WEIGHTS, read from src/config/scoring.ts so the two cannot drift (test/compare.test.ts checks the result). */
const TIER_WEIGHTS = Object.fromEntries(
  [
    ...fs
      .readFileSync(path.join(__dirname, '..', '..', 'src', 'config', 'scoring.ts'), 'utf8')
      .matchAll(/^\s+([1-4]): ([\d.]+),/gm),
  ]
    .slice(0, 4)
    .map((m) => [Number(m[1]), Number(m[2])]),
);

/** @typedef {import('../../src/lib/data-types').Product} Product */
/** @typedef {import('../../src/lib/data-types').Review} Review */
/** @typedef {import('../../src/lib/data-types').Outlet} Outlet */
/** @typedef {Product & {reviews: (Review & {outlet: Outlet})[]}} Joined */

/**
 * The tier-weighted critic score the site shows, unrounded.
 * @param {{reviews: {score: number, outlet: {tier: number}}[]}} p
 */
function criticScore(p) {
  let num = 0;
  let den = 0;
  for (const r of p.reviews) {
    num += r.score * TIER_WEIGHTS[r.outlet.tier];
    den += TIER_WEIGHTS[r.outlet.tier];
  }
  return num / den;
}

/** Every product the site shows (live categories only), each with its reviews and their outlets. @returns {Joined[]} */
function loadJoined() {
  const { products, reviews, outlets } = loadData();
  const outletById = new Map(outlets.map((o) => [o.id, o]));
  const live = liveCategories(products, reviews, loadCategories());
  return products
    .filter((p) => live.has(p.category))
    .map((p) => ({
      ...p,
      reviews: reviews
        .filter((r) => r.productId === p.id)
        .map((r) => ({ ...r, outlet: /** @type {Outlet} */ (outletById.get(r.outletId)) })),
    }));
}

/**
 * One page's copy to write.
 * @template T
 * @typedef {object} Job
 * @property {string} slug
 * @property {string} facts everything the copy is written from
 * @property {(fix: string) => string} writePrompt
 * @property {(copy: T) => string} checkPrompt
 * @property {(reply: any) => string[]} problems shape and voice problems in the writer's reply
 * @property {(reply: any) => T} pick the fields to save, trimmed
 */

/**
 * Writes and checks one page's copy. Null when no attempt passed.
 * @template T
 * @param {Job<T>} job
 * @returns {Promise<T | null>}
 */
async function writeOne(job) {
  let fix = '';
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const reply = parseJsonReply(await openaiText(job.writePrompt(fix)));
    const shape = job.problems(reply);
    if (shape.length) {
      console.log(
        `  ${job.slug}: ${attempt === ATTEMPTS - 1 ? 'not saved' : 'writing again'}: ${shape.join('; ').slice(0, 200)}`,
      );
      fix = ` Your last answer broke these rules, fix them: ${shape.join('; ')}.`;
      continue;
    }
    const copy = job.pick(reply);
    const verdict = parseJsonReply(await geminiText(job.checkPrompt(copy)));
    if (verdict && verdict.ok === true) return copy;
    const problems = Array.isArray(verdict?.problems) ? verdict.problems.map(String) : ['the check did not answer'];
    console.log(
      `  ${job.slug}: check found ${problems.length} problem(s)${attempt === ATTEMPTS - 1 ? ', not saved' : ', writing again'}: ${problems.join(' | ').slice(0, 300)}`,
    );
    fix = ` A fact check of your last answer found these problems; remove or correct each one: ${problems.join('; ')}.`;
  }
  return null;
}

/**
 * Brings a copy file up to date: writes the pages that have none or whose facts changed (`hash`), and keeps the last
 * checked copy of a page whose rewrite fails (it stays a fair summary when a review or two is added; its old hash means
 * the next run tries again). Copy for a page not in `jobs` stays in the file, so a page that stops qualifying for a while
 * comes back; the site only shows pages that qualify. The file is saved after every batch, so a timeout loses little.
 * @template T
 * @param {object} o
 * @param {string} o.label for the log
 * @param {string} o.file
 * @param {Job<T>[]} o.jobs
 * @param {number} o.promptVersion part of every hash: bump it when the prompts or rules change, so every page is written again
 * @param {number} o.timeBudgetMs stop starting new pages after this long, so a slow API cannot eat the refresh's time limit
 * @param {string[]} [o.argv] [--only=<slug>,...] [--dry-run]
 */
async function updateCopyFile({ label, file, jobs, promptVersion, timeBudgetMs, argv = process.argv.slice(2) }) {
  const only = argv.find((a) => a.startsWith('--only='));
  const ONLY = only ? new Set(only.slice('--only='.length).split(',')) : null;
  const today = new Date().toISOString().slice(0, 10);
  /** @type {Record<string, {hash: string, written: string} & T>} */
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const next = { ...saved };
  const todo = [];
  for (const job of jobs) {
    const hash = crypto.createHash('sha256').update(`v${promptVersion}\n${job.facts}`).digest('hex').slice(0, 16);
    if (saved[job.slug]?.hash !== hash && (!ONLY || ONLY.has(job.slug))) todo.push({ job, hash });
  }
  console.log(`${label}: ${jobs.length} pages, ${todo.length} to write`);
  let written = 0;
  let failed = 0;
  const started = Date.now();
  for (let i = 0; i < todo.length; i += CONCURRENCY) {
    if (Date.now() - started > timeBudgetMs) {
      console.log(`${label}: time budget used, ${todo.length - i} left for the next run`);
      break;
    }
    await Promise.all(
      todo.slice(i, i + CONCURRENCY).map(async ({ job, hash }) => {
        /** @type {T | null} */
        let copy = null;
        try {
          copy = await writeOne(job);
        } catch (e) {
          console.log(`  ${job.slug}: ${String(/** @type {Error} */ (e).message).slice(0, 160)}`);
        }
        if (copy) {
          next[job.slug] = { hash, written: today, ...copy };
          written++;
        } else failed++;
      }),
    );
    const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
    if (!argv.includes('--dry-run')) fs.writeFileSync(file, JSON.stringify(sorted, null, 2) + '\n');
  }
  console.log(
    `${label}: ${written} written, ${failed} not written (a page keeps its last checked copy until new copy passes)`,
  );
}

module.exports = { TIER_WEIGHTS, criticScore, loadJoined, updateCopyFile };
