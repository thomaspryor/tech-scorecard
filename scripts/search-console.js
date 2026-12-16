#!/usr/bin/env node
// Weekly pull of Google Search Console data into data/search-console.json, for the daily caretaker and any session
// working on SEO (docs/SEO-PLAN.md). Read-only: it can see search data and nothing else.
//
// No key is stored anywhere. GitHub Actions proves who it is to Google with a short-lived OIDC token (Workload
// Identity Federation), Google swaps that for a one-hour token for a service account, and that service account is a
// restricted (read-only) user on the Search Console property. Setup is in docs/SEARCH-CONSOLE.md.
//
// Needs GSC_WIF_PROVIDER and GSC_SERVICE_ACCOUNT (set in .github/workflows/search-console.yml) and the Actions OIDC
// variables (ACTIONS_ID_TOKEN_REQUEST_URL/TOKEN, present when the job has `id-token: write`).
const fs = require('fs');
const path = require('path');
const { pickSite, windows, round, addHistory } = require('./lib/search-console');

const OUT = path.join(__dirname, '..', 'data', 'search-console.json');
const API = 'https://www.googleapis.com/webmasters/v3';

/**
 * @param {string} url
 * @param {RequestInit} init
 * @param {string} step what this call is for, used in the error (never the token)
 */
async function call(url, init, step) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${step} failed: HTTP ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

/** A one-hour access token for the service account, from the job's GitHub OIDC token. */
async function accessToken() {
  const provider = /** @type {string} */ (process.env.GSC_WIF_PROVIDER);
  const account = /** @type {string} */ (process.env.GSC_SERVICE_ACCOUNT);
  const reqUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const reqToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!reqUrl || !reqToken) throw new Error('No GitHub OIDC token: the job needs `permissions: id-token: write`.');
  const audience = `//iam.googleapis.com/${provider}`;
  const oidc = await call(
    `${reqUrl}&audience=${encodeURIComponent(`https://iam.googleapis.com/${provider}`)}`,
    { headers: { Authorization: `Bearer ${reqToken}` } },
    'GitHub OIDC token',
  );
  const sts = await call(
    'https://sts.googleapis.com/v1/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audience,
        grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
        requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
        scope: 'https://www.googleapis.com/auth/cloud-platform',
        subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
        subjectToken: oidc.value,
      }),
    },
    'Google token exchange',
  );
  const sa = await call(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${account}:generateAccessToken`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sts.access_token}` },
      body: JSON.stringify({ scope: ['https://www.googleapis.com/auth/webmasters.readonly'], lifetime: '600s' }),
    },
    'Service account token',
  );
  return sa.accessToken;
}

async function main() {
  if (!process.env.GSC_WIF_PROVIDER || !process.env.GSC_SERVICE_ACCOUNT) {
    console.log('Search Console is not set up yet (see docs/SEARCH-CONSOLE.md); nothing to do.');
    return;
  }
  const token = await accessToken();
  const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const { siteEntry = [] } = await call(`${API}/sites`, { headers: auth }, 'List properties');
  const site = pickSite(siteEntry);
  if (!site)
    throw new Error(`The service account cannot see the site's property. It sees: ${JSON.stringify(siteEntry)}`);

  /** @param {object} body */
  const query = (body) =>
    call(
      `${API}/sites/${encodeURIComponent(site)}/searchAnalytics/query`,
      { method: 'POST', headers: auth, body: JSON.stringify(body) },
      'Search analytics query',
    ).then((r) => /** @type {import('./lib/search-console').Row[]} */ (r.rows ?? []));

  const w = windows(new Date());
  const empty = { clicks: 0, impressions: 0, ctr: 0, position: 0 };
  const [[total], [prev], queries, pages, daily] = await Promise.all([
    query({ ...w.current }),
    query({ ...w.previous }),
    query({ ...w.current, dimensions: ['query'], rowLimit: 100 }),
    query({ ...w.current, dimensions: ['page'], rowLimit: 250 }),
    query({ ...w.current, dimensions: ['date'] }),
  ]);
  const totals = round(total ?? empty);

  /** @type {{ history?: any[] }} */
  let old = {};
  try {
    old = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  } catch {
    // first run
  }
  const out = {
    site,
    fetchedAt: new Date().toISOString().slice(0, 10),
    window: w.current,
    totals,
    previousWindow: { ...w.previous, ...round(prev ?? empty) },
    daily: daily.map((r) => ({ date: r.keys?.[0], ...round(r) })),
    queries: queries.map((r) => ({ query: r.keys?.[0], ...round(r) })),
    pages: pages.map((r) => ({ page: r.keys?.[0], ...round(r) })),
    history: addHistory(old.history ?? [], { endDate: w.current.endDate, ...totals }),
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log(
    `${site}, ${w.current.startDate} to ${w.current.endDate}: ${totals.clicks} clicks, ${totals.impressions} impressions, ` +
      `average position ${totals.position}; ${pages.length} pages and ${queries.length} queries with impressions.`,
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
