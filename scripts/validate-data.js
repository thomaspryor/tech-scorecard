#!/usr/bin/env node
// Validates data/*.json before build (npm prebuild). Exits 1 on any error.
// The rules live in scripts/lib/validate.js.
const { loadData, loadCategories } = require('./lib/data-files');
const { validateData } = require('./lib/validate');

const data = loadData();
const errors = validateData({
  ...data,
  categories: loadCategories(),
  publicDir: require('path').join(__dirname, '..', 'public'),
});

// Comparison copy (scripts/write-comparisons.js): the right shape and the same voice rules as product copy.
const { copyProblem } = require('./lib/copy-voice');
const comparisons = JSON.parse(
  require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'comparisons.json'), 'utf8'),
);
for (const [slug, c] of Object.entries(comparisons)) {
  if (!/^[a-z0-9-]+-vs-[a-z0-9-]+$/.test(slug)) errors.push(`comparisons.json: bad slug "${slug}"`);
  if (typeof c.whichToGet !== 'string' || !c.whichToGet.trim())
    errors.push(`comparisons.json ${slug}: whichToGet is missing`);
  if (
    !Array.isArray(c.differences) ||
    c.differences.some((/** @type {unknown} */ d) => typeof d !== 'string' || !d.trim())
  )
    errors.push(`comparisons.json ${slug}: differences must be a list of strings`);
  for (const t of [c.whichToGet, ...(c.differences ?? [])])
    if (typeof t === 'string' && copyProblem(t))
      errors.push(`comparisons.json ${slug}: ${copyProblem(t)}: ${t.slice(0, 80)}`);
}

// List summaries (scripts/write-list-summaries.js), same rules.
const { problems: summaryProblems } = require('./write-list-summaries');
const summaries = JSON.parse(
  require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'list-summaries.json'), 'utf8'),
);
for (const [slug, c] of Object.entries(summaries))
  errors.push(...summaryProblems(c).map((/** @type {string} */ x) => `list-summaries.json ${slug}: ${x}`));

for (const p of data.products) {
  const n = data.reviews.filter((r) => r.productId === p.id).length;
  console.log(`${p.id}: ${n} reviews`);
}
if (errors.length) {
  console.error(`\n${errors.length} error(s):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('data OK');
