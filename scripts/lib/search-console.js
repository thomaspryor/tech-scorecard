// Pure helpers for scripts/search-console.js (the weekly Search Console pull), kept here so they can be tested.

const SITE_HOST = 'thetechscorecard.com';
/** Weekly totals kept in data/search-console.json: two years. */
const HISTORY_WEEKS = 104;

/**
 * The Search Console property to read. Prefers the domain property (covers www and apex), then the www URL property.
 * @param {{ siteUrl: string, permissionLevel: string }[]} sites
 * @returns {string | null}
 */
function pickSite(sites) {
  const usable = sites.filter((s) => s.permissionLevel !== 'siteUnverifiedUser').map((s) => s.siteUrl);
  return (
    usable.find((u) => u === `sc-domain:${SITE_HOST}`) ??
    usable.find((u) => u === `https://www.${SITE_HOST}/`) ??
    usable.find((u) => u.includes(SITE_HOST)) ??
    null
  );
}

/**
 * "YYYY-MM-DD" for a date `daysAgo` days before `now` (UTC).
 * @param {Date} now
 * @param {number} daysAgo
 */
function day(now, daysAgo) {
  return new Date(now.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The 28-day window ending 3 days ago (Search Console data lags 2-3 days), and the 28 days before it.
 * @param {Date} now
 */
function windows(now) {
  return {
    current: { startDate: day(now, 30), endDate: day(now, 3) },
    previous: { startDate: day(now, 58), endDate: day(now, 31) },
  };
}

/**
 * @typedef {{ keys?: string[], clicks: number, impressions: number, ctr: number, position: number }} Row
 * @param {Row} r
 */
function round(r) {
  return {
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: Math.round(r.ctr * 10_000) / 10_000,
    position: Math.round(r.position * 10) / 10,
  };
}

/**
 * Adds this week's totals to the history, replacing an entry for the same end date, newest last, capped.
 * @template {{ endDate: string }} T
 * @param {T[]} history
 * @param {T} entry
 * @returns {T[]}
 */
function addHistory(history, entry) {
  return [...history.filter((h) => h.endDate !== entry.endDate), entry]
    .sort((a, b) => a.endDate.localeCompare(b.endDate))
    .slice(-HISTORY_WEEKS);
}

module.exports = { pickSite, windows, round, addHistory, HISTORY_WEEKS };
