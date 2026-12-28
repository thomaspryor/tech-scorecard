#!/usr/bin/env node
// Daily refresh: compares data/reviews.json with the committed copy and fails when more than MAX_LOST published reviews are gone,
// so a fault that wipes reviews is stopped before it is published (the workflow then commits nothing and opens its alert issue).
// Usage: node scripts/check-review-loss.js
const { execFileSync } = require('child_process');
const path = require('path');
const { loadData } = require('./lib/data-files');
const { lostReviews, MAX_LOST } = require('./lib/review-loss');

const before = JSON.parse(
  execFileSync('git', ['show', 'HEAD:data/reviews.json'], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  }),
);
const after = loadData().reviews;
const lost = lostReviews(before, after);
console.log(`review-loss check: ${before.length} published before, ${after.length} now, ${lost.length} gone`);
if (lost.length) console.log(`  gone: ${lost.slice(0, 20).join(', ')}${lost.length > 20 ? ', ...' : ''}`);
if (lost.length > MAX_LOST) {
  console.error(
    `::error::This run would take ${lost.length} published reviews off the site (limit ${MAX_LOST}); stopping.`,
  );
  process.exit(1);
}
