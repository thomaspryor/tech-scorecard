#!/usr/bin/env node
// After a build, adds every /best/<slug>/ page the site now publishes to data/roundup-slugs.json, so a list page that
// Google has seen keeps its URL when prices or counts shift later (src/lib/roundups.ts). Run by the daily refresh after
// `npm run build`; its commit step picks up the file. Only ever adds.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'data', 'roundup-slugs.json');
const BEST = path.join(ROOT, 'out', 'best');

if (!fs.existsSync(BEST)) {
  console.log('keep-roundups: no build output (out/best); nothing to do.');
  process.exit(0);
}
const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const published = fs
  .readdirSync(BEST, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(BEST, d.name, 'index.html')))
  .map((d) => d.name)
  .sort();
const added = published.filter((s) => !data.slugs.includes(s));
if (added.length) {
  data.slugs.push(...added);
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');
}
console.log(
  `keep-roundups: ${published.length} list pages published, ${added.length} newly protected${added.length ? `: ${added.join(', ')}` : ''}.`,
);
