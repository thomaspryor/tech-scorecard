// Tier weights, same shape as Broadway Scorecard's src/config/scoring.ts.
export const TIER_WEIGHTS: Record<1 | 2 | 3 | 4, number> = {
  1: 1.0,
  2: 0.75,
  3: 0.4,
  4: 0.2,
};

export const TIER_DESCRIPTIONS: Record<1 | 2 | 3 | 4, string> = {
  1: 'Major national outlets with full-time reviews staff (The Verge, WSJ, CNET, Engadget, Wired)',
  2: "Large dedicated tech publications (Tom's Guide, TechRadar, PCMag, ZDNET, Digital Trends)",
  3: 'Specialist outlets and general-interest publications (GSMArena, Pocket-lint, Popular Mechanics, Daily Mail)',
  4: 'Blogs, newsletters and smaller outlets',
};

/** Minimum reviews before a product gets a score instead of TBD. */
export const MIN_REVIEWS_FOR_SCORE = 3;

/**
 * Minimum reviews before a scored product can appear in a top list (Top gadgets, best-to-buy, category and
 * roundup pages), so a few early reviews cannot put it at number 1. Owner's decision, 2026-12-31.
 */
export const MIN_REVIEWS_FOR_TOP_LISTS = 5;

/** Below this many reviews the product page labels the score as early. */
export const EARLY_SCORE_BELOW = 10;
