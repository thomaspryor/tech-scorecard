// Published reviews that a pipeline run would take off the site (scripts/check-review-loss.js). Ported idea from Broadway
// Scorecard's review-loss alarm (BRO-9840, BRO-9844).

/** More published reviews than this missing after a refresh is a fault. The 50 data commits before 2026-12-28 lost none. */
const MAX_LOST = 5;

/** @typedef {{productId: string, outletId: string}} Ref */
/** @param {Ref} r */
const key = (r) => `${r.productId}/${r.outletId}`;

/**
 * "product/outlet" of every review in `before` that `after` no longer has. A review whose address, quote or score changed is not lost.
 * @param {Ref[]} before
 * @param {Ref[]} after
 */
function lostReviews(before, after) {
  const have = new Set(after.map(key));
  return before.map(key).filter((k) => !have.has(k));
}

module.exports = { lostReviews, MAX_LOST };
