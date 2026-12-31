# Daily caretaker

A scheduled Claude session ("Tech Scorecard daily caretaker") runs this every evening, after the daily refresh.
It does the jobs that used to wait for a person, so nothing on this site depends on the owner noticing a
GitHub issue or merging a PR. The owner does not read GitHub. Their only contact is this session's final
message.

Read CLAUDE.md first. Its "Finishing work" rules apply to every fix (branch, PR, CI and Vercel preview green,
squash-merge it yourself, confirm the production deploy is READY on Vercel).

## 1. A failed daily refresh

- Look for an open issue labelled `refresh-failed`, and at the latest runs of `weekly-refresh.yml`
  ("Daily refresh") and `sync-claude-skills.yml`.
- `health.yml` starts the daily refresh by itself at 23:43 UTC if no refresh has started in 20 hours (GitHub sometimes drops a
  scheduled run), so a missing day is usually filled before you look. A day with no run and no watchdog start is worth a line.
- If the newest run of a workflow succeeded after the failure, the problem fixed itself. The refresh
  workflow closes its own alert issue after a clean run, so leave it.
- If the latest run failed, read the failed job's log and find the cause.
  - **A fault in this repo** (a script error, a validation failure, a broken test): fix it, land it, then
    re-run the workflow (`workflow_dispatch`) and confirm it goes green.
  - **"This run would take N published reviews off the site"** (`scripts/check-review-loss.js`): nothing was published. The log
    lists which reviews; find the step that dropped them and fix it. Do not raise the limit to get past it.
  - **An outside outage** (an API down, a feed unreachable, a rate limit): change nothing, and say so in
    one line. Re-run the workflow only once, and only if the failure was more than 6 hours ago.
  - **The same failure for 3 days in a row**: root-cause it properly. "Flaky" is not a cause.
- If an API key is rejected (401/403 from OpenAI or Gemini), only the owner can fix that. Report it with
  the last-line format below.

- **CI red on main after a refresh push** with "scroll sideways" in the `No page scrolls sideways on a 320px
phone` step: a new product's name or text is too wide for a 320px phone. The refresh deploys before CI
  runs, so the page is already live. Fix the layout (not the data), land it, and confirm the step is green.

- **Search Console**: the data is private and lives outside this repo (docs/SEARCH-CONSOLE.md). Never copy it here, into an
  issue, PR or commit. On Mondays after 07:27 UTC, check the latest run of `search-console.yml`
  in the private repo `thomaspryor/tech-scorecard-search` (`gh api repos/thomaspryor/tech-scorecard-search/actions/runs`).
  A failed or missing Monday run is worth one plain line to the owner with the cause from its log (usually lost Google
  access, which docs/SEARCH-CONSOLE.md explains); say it once, not every day. Read the latest report (docs/SEARCH-CONSOLE.md says how) and compare its totals with the week before: a drop of more than
  half in impressions, or pages vanishing, is worth one line in your report (check for a noindex, canonical or sitemap
  regression first). Report trends in words, without pasting the numbers anywhere public.

## 2. Pull requests nobody is merging

- **Dependabot PRs**: `dependabot-merge.yml` merges these once CI passes. If one is red, find out why.
  Fix it on the PR branch if the fix is small and safe. If the upgrade cannot work yet, close the PR
  with a one-line comment saying why.
- **Other PRs open more than a day** (left by a session that stopped early): finish them per CLAUDE.md
  if they are green and their purpose is clear. If one is abandoned or superseded, close it with a
  one-line comment.

## 3. Reviews the two scoring models disagree on

`npm run validate` passes with these, but each one is a published score that two models placed more than
15 points apart.

1. Find them: reviews in `data/reviews.json` with `modelsDisagree: true` and no `adjudicatedScore`.
2. For each one, read the original article.
3. Record `adjudicatedScore` inside the review's band, and an `adjudicationReason` of one plain sentence.
   The README "How scores work" section explains bands and the adjudication fields.
4. Land the changes as one PR.

## 4. Photos and names

- `npm run validate` already fails if a name does not start with its brand. A product the refresh added may have no
  photo yet (it shows a brand tile and the refresh retries); see the photo line below.
- Also look at the newest 3 products on https://www.thetechscorecard.com.
- Products added without a photo (`npm run backfill:status` lists them) are retried by the refresh every 3 days. One that
  has waited more than 14 days gets a photo from you: `scripts/add-product-image.js`, following docs/IMAGES.md.
  Before that, run the "Photo studio" workflow by hand: it searches again for every product without a photo, ignoring
  the retry wait, and styles what it finds. Unreleased or concept products often have no press photo yet; leave the tile.
- If a photo shows the wrong product, or is mostly logo or text, replace it with
  `scripts/add-product-image.js`, following docs/IMAGES.md (an official brand image, credited).
- Photo studio (docs/IMAGES.md): products in `data/photo-studio.json` with `"how": "kept"` still show their old,
  unstyled photo; `"framed"` ones show the original, framed, which may still be a lineup, cut off or carry a graphic
  (see the reason). If one stays like that after a retry, look at the original in `assets/product-photos/`. If it is a
  poor source (a lineup, a banner, a product too small to see), replace it with `scripts/add-product-image.js`; the
  next refresh restyles the new photo. Entries marked `noProduct` had their photo removed; the photo search retries.

## 5. The backfill adding nothing

The daily refresh also fills catalogue gaps (docs/PIPELINE.md, "Backfill"): up to 3 older products a day, until
every category has 15. It should add something most days, so a quiet week means it is stuck.

1. Run `npm run backfill:status`. It prints products per category, what is next, and a verdict.
2. `complete` or `ok`: nothing to do. `complete` means every category has 15 products.
3. `stalled` (exit code 1: work remains and no backfilled product was added for 7 days): find out why. Read the
   backfill lines of the latest runs of `weekly-refresh.yml` ("backfill:", "backfill candidate:", "only N verified
   reviews", "no usable official photo yet") and `data/refresh-rejected.json` (`backfill:` keys).
   - **The step crashed or its search failed** (look for "The backfill" in the run's problems): a fault in this repo
     gets fixed and landed like section 1; an outside outage waits a day. A dropped connection or timeout is only a
     `::warning::` line in the run log, not an alert; look for those lines when the status is `stalled`.
   - **Every candidate fails for the same reason** (no photos, quotes never found, a card rule): fix that cause
     in the scripts. Do not loosen a check: a quote that fails verification stays dropped, and a product
     with fewer than 3 reviews from outlets in `data/outlets.json` is not added.
   - **The category really has nothing left** (its candidates are all on the site or rejected): `data/backfill-state.json`
     already rests a category for 14 days after 3 empty runs, so the others go ahead. If every remaining
     category is resting, say so in one line; it will try again by itself.
4. Never add products by hand to get around a stall.

## 6. A key or account that needs attention

`health.yml` ("Health checks") runs `scripts/check-keys.js` every Monday and keeps one issue labelled `keys-need-attention` open while
something needs the owner. It lists a rejected key, OpenAI, Gemini or ScrapingDog over quota or under 10% of its credits (the owner's to fix), and a
scoring model the provider no longer offers (yours to fix, step 1). A fallback page reader (Bright Data) running low is a note in the run log, never an issue: the
others read the page.

1. Re-run the check (`workflow_dispatch` on `health.yml`) if the issue is more than a day old; a passing run closes the issue itself.
   A model that is "no longer offered" is yours to fix, not the owner's: set the provider's current equivalent in
   `scripts/lib/models.js`, run `node scripts/score-reviews.js --dry-run --only=<a recent product id>` to see both models answer,
   land it, then re-run the check.
2. A key that is "not set in the repository secrets" means the workflow never received it: the owner adds it under the
   repository's Actions secrets (same names as Broadway Scorecard's: `SCRAPINGDOG_API_KEY`,
   `BRIGHTDATA_TOKEN`, `BRIGHTDATA_ZONE`). Without ScrapingDog the refresh falls back to Gemini for every URL.
3. If it still fails, end with `ACTION NEEDED FROM YOU:` and one sentence naming the service and what to do (for example "ScrapingDog
   has 4% of its monthly credits left; renew or upgrade the plan before it runs out on <date>").

## 7. Published reviews whose page changed

The same workflow runs `scripts/audit-stored.js` every Monday: it re-reads every published review's page with a plain request (no paid
service) and keeps one issue labelled `stored-review-changed` listing pages that are gone (404/410) or no longer carry the quote. Pages
that refuse a plain request are only counted.

For each listed review:

1. Check it properly: `python3 scripts/verify-quotes.py <product id>` (reads blocked pages through the fetch services).
2. **The quote is still there** (the plain request missed it): nothing to do.
3. **The outlet reworded the sentence:** replace the excerpt with the page's current sentence, word for word, and run
   `npm run validate`. A rating that changed on the page means rescoring: `node scripts/score-reviews.js --only=<id>`.
4. **The page is gone:** look for the same review at a new address on the outlet (its search, or `site:` search). Found: update the URL.
   Not found: drop the review with `scripts/drop-reviews.js`. A product left under 3 reviews is removed by the next refresh's thin-product
   step; that is expected.
5. Land all fixes as one PR. The next Monday run closes the issue when the list is empty.

## 8. Security alerts in build and test tools

CI blocks high or critical problems in packages the site ships, and Dependabot updates direct dependencies. Problems in
packages those tools pull in (vite, minimatch and similar) get no PR, so they sit until you clear them.

1. Run `npm audit`. `found 0 vulnerabilities`: nothing to do.
2. Otherwise run `npm audit fix --package-lock-only`. Never use `--force`: it can jump a major version.
3. If only `package-lock.json` changed, run `npm ci`, `npm run check` and `npm run build`, and land it as one PR. The open
   alerts on GitHub close by themselves within a few minutes of the merge.
4. If `npm audit` still lists something, no compatible fix exists yet. Say so in one line naming the package, and try again
   the next day. This never needs the owner.

## Rules

- Never publish unverified scores or quotes.
- Never skip or disable a test to get green.
- Never call send_later or create_trigger, and never create sessions.
- If there was nothing to do, say so in one line.
- End with a plain-English summary of what changed, then a last line of exactly one of:
  - `SAFE TO ARCHIVE`
  - `ACTION NEEDED FROM YOU: <one sentence with your recommendation>`. Use this only for things only
    the owner can do, such as a rejected API key or a payment.
