// Pure decisions for the weekly health checks (scripts/check-keys.js, scripts/audit-stored.js), so the tests cover them without
// the network. Each check turns what it saw into findings; a finding is either `action` (something only the owner can fix: a key
// was rejected, or a service the site depends on is out of credits) or `note` (worth knowing, fixes itself or has a fallback).
// Only `action` findings open the GitHub issue the caretaker reads (docs/CARETAKER.md), so a fallback running low never emails anyone.

/**
 * `text` is the stable part (it is what decides whether the issue is posted to again); `detail` carries numbers that change from
 * week to week and is shown under it.
 * @typedef {{level: 'action' | 'note', text: string, detail?: string}} Finding
 */

/** Below this share of credits left, a service the site depends on is reported. */
const LOW_SHARE = 0.1;

/**
 * What a key check's answer means. `kind` says what the service is for: `required` (OpenAI and Gemini score every review; ScrapingDog
 * runs the outlet search and is the first page reader) or `fallback` (Bright Data only reads pages the others could not).
 * @param {object} o
 * @param {string} o.name
 * @param {'required' | 'fallback'} o.kind
 * @param {number} o.status HTTP status, 0 when the request failed
 * @param {any} [o.body] parsed JSON body, when there is one
 * @returns {Finding[]}
 */
function keyFindings({ name, kind, status, body }) {
  /** @type {Finding[]} */
  const out = [];
  // A 403 counts only when the service itself answered (a JSON body): a proxy or firewall in between also says 403.
  const fromService = body !== undefined;
  const rejected =
    status === 401 ||
    (status === 403 && fromService) ||
    body?.success === false ||
    (name === 'Gemini' && status === 400);
  if (rejected)
    return [{ level: 'action', text: `${name}: the API key was rejected (HTTP ${status}). It needs a new key.` }];
  if (status === 429)
    return [
      { level: kind === 'required' ? 'action' : 'note', text: `${name}: over its quota or rate limit (HTTP 429).` },
    ];
  if (status !== 200)
    return [{ level: 'note', text: `${name}: could not be checked (HTTP ${status || 'no answer'}).` }];
  const credits = creditsOf(name, body);
  if (credits) {
    const left = credits.max - credits.used;
    const share = credits.max > 0 ? left / credits.max : 1;
    if (left <= 0)
      out.push({
        level: kind === 'required' ? 'action' : 'note',
        text: `${name}: out of credits.`,
        detail: `${credits.used} of ${credits.max} used.`,
      });
    else if (share < LOW_SHARE)
      out.push({
        level: kind === 'required' ? 'action' : 'note',
        text: `${name}: under ${Math.round(LOW_SHARE * 100)}% of its credits left.`,
        detail: `${left} of ${credits.max} left (${Math.round(share * 100)}%).`,
      });
  }
  if (name === 'Bright Data' && (body?.plan?.disable || body?.disable))
    out.push({ level: 'note', text: `Bright Data: the zone is disabled (${body.plan?.disable || body.disable}).` });
  return out;
}

/**
 * Whether the model the pipeline calls is still offered, read from the model list the key check already fetches (ported idea from
 * Broadway Scorecard's provider retirement audit, BRO-9426). A retired model makes every scoring call fail, and the refresh then
 * drops each new review as unscored, which reads like a quiet day rather than an outage. A list that cannot be read, or that
 * has more pages than were fetched, proves nothing and gives no finding.
 * @param {'OpenAI' | 'Gemini'} name
 * @param {any} body the parsed model list
 * @param {string} model
 * @returns {Finding[]}
 */
function modelFindings(name, body, model) {
  /** @type {string[] | null} */
  let ids = null;
  if (name === 'OpenAI' && Array.isArray(body?.data)) ids = body.data.map((/** @type {{id?: string}} */ m) => m?.id);
  if (name === 'Gemini' && Array.isArray(body?.models) && !body.nextPageToken)
    ids = body.models.map((/** @type {{name?: string}} */ m) => String(m?.name || '').replace(/^models\//, ''));
  if (!ids || !ids.length || ids.includes(model)) return [];
  return [
    {
      level: 'action',
      text: `${name}: the model the pipeline uses (${model}) is no longer offered. A session picks its current replacement in scripts/lib/models.js.`,
    },
  ];
}

/**
 * Credits used and available, for the services that report them.
 * @param {string} name
 * @param {any} body
 * @returns {{used: number, max: number} | null}
 */
function creditsOf(name, body) {
  if (!body) return null;
  if (name === 'ScrapingDog' && Number.isFinite(body.requestLimit) && Number.isFinite(body.requestUsed))
    return { used: body.requestUsed, max: body.requestLimit };
  return null;
}

/**
 * What re-reading a stored review found. Only a page that is plainly gone (404/410) or a full page that no longer carries the
 * quote is a finding; a page that refuses a plain request is not (the daily pipeline reads those through the paid services).
 * @param {{status: number, blocked: boolean, textLength: number, quoteFound: boolean, incomplete?: boolean}} r
 * @returns {'gone' | 'quote-missing' | 'unknown' | 'ok'}
 */
function storedVerdict({ status, blocked, textLength, quoteFound, incomplete = false }) {
  if (status === 404 || status === 410) return 'gone';
  if (status < 200 || status >= 300 || blocked) return 'unknown';
  if (quoteFound) return 'ok';
  // A later page of a multi-page review refused the request: the quote may be on it.
  if (incomplete) return 'unknown';
  // A short page is a teaser or a script shell, not proof the quote went away.
  return textLength >= 3000 ? 'quote-missing' : 'unknown';
}

/**
 * The issue text for a set of findings: one "- " line each (the alert script compares these lines to decide whether to post).
 * @param {string} intro
 * @param {Finding[]} findings
 */
function issueBody(intro, findings) {
  const action = findings.filter((f) => f.level === 'action');
  const notes = findings.filter((f) => f.level === 'note');
  if (!action.length) return '';
  return [
    intro,
    '',
    ...action.flatMap((f) => [`- ${f.text}`, ...(f.detail ? [`  ${f.detail}`] : [])]),
    ...(notes.length
      ? ['', 'Also noted (no action needed):', ...notes.map((f) => `  ${f.text}${f.detail ? ` ${f.detail}` : ''}`)]
      : []),
    '',
    'The daily caretaker session (docs/CARETAKER.md) picks this up.',
    '',
  ].join('\n');
}

module.exports = { keyFindings, modelFindings, creditsOf, storedVerdict, issueBody, LOW_SHARE };
