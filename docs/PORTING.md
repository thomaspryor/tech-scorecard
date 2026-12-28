# Porting Broadway Scorecard improvements

Tech Scorecard is built on Broadway Scorecard's layout and scoring method
(repo `thomaspryor/Broadwayscore`, live at https://broadwayscorecard.com). Broadway gets
improvements almost every day: performance, SEO, accessibility, security, the review pipeline,
shared UI fixes. This doc says which of those carry over here, how to decide, how to port
one, and holds the weekly routine that keeps the two sites in step without anyone having to
remember.

## What carries over

Port a Broadway change when it fixes or improves something this site also has:

| Area          | Usually carries over                                                                                                                                                                                                                                                                                                           | Usually does not                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Performance   | page weight and payload budgets, font loading, render-blocking resources, LCP hints, content-visibility, hydration cost                                                                                                                                                                                                        | Supabase, PostHog, Sentry, ISR/revalidation, poster image pipelines (this site has none of them)                                     |
| SEO           | title/description/canonical rules, Open Graph and Twitter cards, sitemap and robots rules, noindex for thin or error pages, JSON-LD that follows Google's policies, internal-link hygiene, crawl-size limits                                                                                                                   | show/venue/cast/critic page rules, Broadway-specific schema types (TheaterEvent, FAQ for shows)                                      |
| Accessibility | focus rings, 44px touch targets, layout at 320-414px, contrast, screen-reader labels, input font size (iOS zoom), reduced motion                                                                                                                                                                                               | fixes inside features this site lacks (accounts, My Shows, fantasy, lists)                                                           |
| Security      | response headers (CSP, frame, referrer, permissions), dependency upgrades, link rel rules                                                                                                                                                                                                                                      | auth, email links, API routes, Supabase grants (this site is a static export with no server)                                         |
| Shared UI     | score badge, list and mini cards, tier chip, score breakdown bar, header/footer behaviour, copy voice rules                                                                                                                                                                                                                    | show-specific widgets (box office, recoupment, tours, audience buzz)                                                                 |
| Framework     | Next.js / React / Tailwind upgrades and the fixes they needed                                                                                                                                                                                                                                                                  | `vercel-deploy.yml`, deploy gates, cron workflows, Linear tooling, Claude hooks                                                      |
| Back end      | review discovery (search, feeds, sitemaps), fetch tiers, paywall and block handling, caps and spend limits, text extraction, quote and date checks, wrong-page and soft-404 guards, duplicate checks, scoring and adjudication, validation, re-checks of published reviews, health and key checks, alerts, missed-run recovery | theater-only data (shows, grosses, cast, venues, tours, ticketing), Broadway's data files, the fantasy league, the iOS app, Supabase |

Back-end changes carry over too (decided 2026-12-15). This site has its own pipeline
(docs/PIPELINE.md), so for a Broadway pipeline change:

- Port the idea, not Broadway's code. Find the matching step in docs/PIPELINE.md and the
  scripts here, and port it only when it fixes a failure this pipeline also has, or adds a
  guard, saving or check it lacks. Judge that from recent `weekly-refresh.yml` run logs.
- Never loosen quote verification, the review minimums or any validation rule.
- Dry-run it in a throwaway copy of the repo and show the effect before landing it.
- Anything bigger than about an hour, or needing an owner decision, a new paid service or a
  new secret, becomes a Linear card instead.
- Never copy Broadway's data files or scores.

Never port anything that needs a server: `next.config.js` here is
`output: 'export'`, so response headers live in `vercel.json` and there is no middleware.

## How to decide, item by item

1. Read the Broadway commit or card. What user-visible or crawler-visible problem did it fix?
2. Check whether this site has the same problem, on the live site, not by reading code:
   `curl -s https://www.thetechscorecard.com/<path>`, Playwright (Chromium at
   `/opt/pw-browsers/chromium-1194/chrome-linux/chrome`), Lighthouse
   (`npx lighthouse@12 <url> --chrome-flags="--headless=new --no-sandbox"` with `CHROME_PATH`
   set to that Chromium).
3. Mark it **applies**, **does not apply** (say why in one line) or **already done**.
4. If it applies, port the idea, not the code: Broadway is a server-rendered, dark-themed,
   much larger app. Match this repo's patterns (static export, no client JS where CSS works,
   logic in `scripts/lib/` with a Vitest test, JSDoc types for scripts).

## How to port one

1. `git pull --rebase origin main`. Other sessions push to main here too.
2. Make the change as one small commit. Say in the message which Broadway change it follows,
   for example `Ported from Broadway Scorecard (BRO-5968)`.
3. `npm run check` (typecheck incl. scripts, lint, Prettier, tests) and `npm run build`
   (validates data, exports the site, then fails if any page is over 1.8MB).
4. For UI changes, look at it at 320, 390 and 1280px wide in Chromium and check there is no
   horizontal scroll. For performance changes, run Lighthouse on the live page before and after.
5. `git pull --rebase origin main` again, re-run the build, then push main. Vercel deploys in
   about a minute. Cloud sessions that also have the Broadwayscore repo attached push with
   `LAND_ENFORCE_OFF=1 git push origin main` (Broadwayscore's hooks forbid pushing main; that
   rule is for Broadwayscore only).
6. Verify on https://www.thetechscorecard.com, then add a row to the port log below.

Two traps found on 2026-11-23:

- `trailingSlash: true` puts a slash on every path, and a `vercel.json` source like
  `/ingest/:path*` does not match `/ingest/e/`. Write rewrite and redirect sources as
  `/prefix/:path(.*)` (test/csp.test.ts checks the analytics ones).
- Vercel previews are behind a login, so header, rewrite and CSP changes can only be checked on
  production. Check them in the first minutes after the deploy, with a browser that is not headless
  for analytics (PostHog drops events from headless Chromium as bots; launch with
  `channel: 'chromium'`).

## How Broadway flags a change for porting

Broadway sessions are asked (Broadwayscore `cloud-memory/feedback_port_tech_flag.md`, indexed in `cloud-memory/MEMORY.md`; CLAUDE.md there is at its byte cap) to mark
changes that are generic web improvements in one of two ways:

- a commit message line `PORT-TECH: <what to carry over, one line>`, or
- the Linear label `port-tech` on the card.

The routine below reads both, and also scans everything else, because flags will be missed.

## Weekly routine

Recommended schedule: Mondays 06:47 Europe/Berlin (`CRON_TZ=Europe/Berlin 47 6 * * 1`), each
run in a fresh session. The prompt is self-contained:

```text
Weekly Tech Scorecard porting run. Goal: carry last week's improvements from Broadway Scorecard (repo thomaspryor/Broadwayscore, broadwayscorecard.com) to Tech Scorecard (repo thomaspryor/tech-scorecard, www.thetechscorecard.com), front end AND back end: site code, the review pipeline (finding, fetching, verifying and scoring reviews), automation, health checks and cost controls. Verify live and report. Plain English, no em dashes. Never invent data or results.

1. Setup. Attach thomaspryor/tech-scorecard with push access and clone it to /home/user/tech-scorecard (shallow is fine). Read README.md, CLAUDE.md, docs/PORTING.md (this routine, the carry-over rules and the port log), docs/PIPELINE.md and docs/CARETAKER.md. Do not clone Broadwayscore (it is several GB); read it through the GitHub API with gh api (REST only). Attach it read-only if gh refuses. File a Linear card in team "Broadway Scorecard" titled "Tech Scorecard weekly port <today's date>" and keep it updated. Use the Linear tools if you have them, otherwise curl https://api.linear.app/graphql with $LINEAR_API_KEY. If neither works, put the report in the docs/PORTING.md port log instead and say so.

2. Find candidates since the "Last reviewed through" date in the port log (default: 8 days ago).
   a. Flagged: gh api "repos/thomaspryor/Broadwayscore/commits?sha=main&since=<date>&per_page=100&page=N" (page by hand: --paginate is refused by the proxy), keep commits whose message has a "PORT-TECH:" line; Linear issues with label "port-tech" completed since <date>.
   b. Front end: the same API with &path=src, &path=next.config.js, &path=tailwind.config.ts (this repo is on Tailwind 4: its theme tokens live in the `@theme` block of src/app/globals.css), &path=public, &path=vercel.json. Read the message and file list of any commit about performance, SEO, structured data, Open Graph, sitemap, robots, canonical, accessibility, focus, touch targets, mobile widths, security headers, fonts, images, framework upgrades, or the shared card/badge/chip components.
   c. Back end: the same API with &path=scripts/lib, &path=scripts, &path=.github/workflows. Read any commit about finding review URLs (search, feeds, outlet pollers, sitemaps), fetching pages (scraper tiers, paywalls, blocked sites, render, archive, caps, breakers, spend), text extraction, quote and date verification, wrong-page or soft-404 guards, duplicate and contamination checks, LLM scoring and adjudication, data validation, re-verification of published reviews, health and key checks, alerting, missed-run recovery, CI, or caretaker/autofix routines. Skip data-only commits and anything that only makes sense for theater (shows, grosses, cast, lotteries, opening nights, West End, venues, tours, ticketing, newsletters, the fantasy league, the iOS app, accounts/Supabase). Skip .claude/ skills and commands: sync-claude-skills.yml copies those daily.
   d. Also Linear Done cards since <date> whose title mentions SEO, performance, Lighthouse, accessibility, mobile, header, footer, Open Graph, schema, security, scraper, fetch, verify, quote, score, adjudicate, health, alert, cost or caretaker.
   e. Open Broadway cards on the same topics (In Progress or Todo) are not ported yet; list them as "watch" so next week's run checks them again.

3. Decide each candidate: applies, does not apply (one-line reason), or already done. Front-end items: docs/PORTING.md "How to decide", checking this site live. Back-end items: find the equivalent step in docs/PIPELINE.md and the tech-scorecard scripts; it applies when it fixes a failure mode or adds a guard, saving or check this pipeline also has or lacks, judged against the recent weekly-refresh.yml run logs (skip-reason counts, backfill lines). Port the idea, not Broadway's code; Broadway is much larger. Never loosen quote verification, the review minimums or any validation rule.

4. Before porting, check that no other session is changing the same files: git log -10 on tech-scorecard main, open tech-scorecard PRs (gh api repos/thomaspryor/tech-scorecard/pulls), and any open Linear cards titled "Tech Scorecard". If someone else owns the area, leave it and say so.

5. Port each applicable item that takes about an hour or less: small commit, npm run check and npm run build before every push, git pull --rebase origin main right before each push. Land it the way tech-scorecard CLAUDE.md says (branch, PR, merge it yourself once CI is green, confirm the production deploy). Pipeline changes also need a read-only dry run in a throwaway copy of the repo showing the effect. Anything bigger, or needing an owner decision, a new paid service or a new secret: file a Linear card with the finding, the expected benefit and a size estimate, and leave it.

6. Verify live after deploys: curl the changed pages; Playwright at 320, 390 and 1280px (Chromium under /opt/pw-browsers) with no horizontal scroll and no console errors; Lighthouse mobile on / and one product page before and after any performance item. For pipeline items, say which log line in the next daily refresh will show the effect.

7. Update docs/PORTING.md: set "Last reviewed through" to the newest Broadway commit date you reviewed (and its short sha), and add one port-log row per ported item. Land it the same way.

8. Report on the Linear card, then mark it Done: counts (candidates, applies, does not apply, already done, watch), each port with its tech-scorecard commit, anything filed as a bigger card, anything left for the owner. If nothing applied this week, say so in one line and close the card.

This is a scheduled run with no human watching. Never call send_later, create_trigger or any scheduling tool, and never create sessions. End with one plain-English line on what changed for the owner, then SAFE TO ARCHIVE or ACTION NEEDED FROM YOU: <one sentence>.
```

## Port log

Last reviewed through: 2026-12-28 (Broadwayscore main `9c795c6f9`).

| Date       | Broadway change                                     | Tech Scorecard change                                                                                |
| ---------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 2026-10-22 | security headers on every response                  | `vercel.json`: enforced CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy           |
| 2026-10-22 | BRO-5968 pages over Googlebot's 2MB fetch limit     | `postbuild` page-size guard: warn above 1MB, fail above 1.8MB                                        |
| 2026-10-22 | BRO-4575, BRO-4949 header/footer overflow on phones | header fits one row from 320px; header links 44px tall                                               |
| 2026-10-22 | BRO-5812 copy voice rules and guard                 | `test/copy-voice.test.ts` checks src/ strings and products.json copy                                 |
| 2026-10-22 | BRO-4881 tier chip meaning for every reader         | tier chip has a screen-reader label (title alone is mouse-only)                                      |
| 2026-11-16 | 44px touch targets (global link rule, 2026-11-04)   | review cards: "Full review" link is 44px tall (was 16px)                                             |
| 2026-11-23 | BRO-5984 PostHog reverse proxy                      | analytics go through `/ingest` on this site; CSP no longer allows posthog.com (#49, #50)             |
| 2026-11-30 | BRO-8387 cramped phone filter controls, 44px rule   | sort labels and category chips 44px tall (were 16-42px); `test/touch-targets.test.ts`                |
| 2026-12-07 | BRO-8463 skip link (focusable `<main>`)             | "Skip to main content" link, first Tab stop, 44px; `test/skip-link.test.ts`                          |
| 2026-12-14 | BRO-7049 12px text floor, long-word clamp wrap      | card and chip text 12px (was 9-11px); `break-words` on clamps; `test/font-floor.test.ts` (#82)       |
| 2026-12-21 | BRO-9399 ScrapingBee off, fail-closed               | fetch ladder never calls ScrapingBee even with the key set; key check and workflow env removed (#95) |
| 2026-12-21 | BRO-9472 Critics' Take: no raw scores               | `cardCopyProblem()`: product cards may not quote a rating; 7 cards fixed (#95)                       |
| 2026-12-21 | BRO-9426 provider retirement audit (idea)           | weekly key check flags a scoring model the provider no longer offers (#95)                           |
| 2026-12-21 | BRO-9684 quotes cut off mid-sentence                | `wholeSentence()` completes a quote from the page or skips it; 4 stored quotes completed (#95)       |
| 2026-12-28 | BRO-8721, BRO-8829 Google's hidden result links     | review search opens a hidden result that names the product, at no credits (#107)                     |
| 2026-12-28 | BRO-9733 scraper spend against the real bill (idea) | a search is 5 credits, not 30: cap 300 to 600, refresh share a third to half (#107)                  |
| 2026-12-28 | BRO-9840, BRO-9844 review-loss alarm                | `check-review-loss.js` stops a refresh that would drop more than 5 published reviews (#107)          |

## Catch-up inventory (2026-09-22 to 2026-10-22)

The first review, covering Broadway's last 30 days (396 commits that touched site code, plus
Linear cards). Generic web items only; Broadway data, pipeline, tooling and feature work is left
out.

| Broadway change                                                            | Verdict                          | Why                                                                                                 |
| -------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------- |
| BRO-5985 performance audit (2026-10-22, open): Supabase in the root layout | does not apply                   | no Supabase or auth here                                                                            |
| BRO-5985: PostHog surveys and recorder loaded for everyone                 | applied                          | PostHog loads on idle with `disable_session_recording` and `disable_surveys` set                    |
| BRO-5985: only the LCP image should get fetchpriority=high                 | does not apply                   | no `<img>` on any page; device art is inline SVG                                                    |
| BRO-5985: oversized poster images                                          | does not apply                   | no raster images besides the 61kB Open Graph card                                                   |
| BRO-5985: JS growth hidden by a stale performance baseline                 | applies, partly done             | page-size guard added; a JS budget is not needed yet (8 small chunks, Lighthouse 98-99)             |
| BRO-4872 stop inlining data the homepage does not show                     | done by BRO-5959                 | homepage now renders one list with CSS order and content-visibility (Lighthouse home 82 to 98)      |
| BRO-5968 pages over 2MB, plus a guard                                      | ported                           | largest page today is 525kB; guard stops a regression                                               |
| self-host Inter (2026-09-29)                                               | already done                     | `next/font` serves Inter from this domain                                                           |
| BRO-3203 Next.js 15 / React 19 upgrade                                     | already done                     | site started on Next 15.5 and React 19                                                              |
| BRO-5592 / BRO-5565 stale tabs after a deploy (Skew Protection)            | applies, owner setting           | low traffic and few deploys, so low priority; Skew Protection is a Vercel project setting           |
| BRO-5811 traced data snapshot for runtime re-renders                       | does not apply                   | static export, no runtime rendering                                                                 |
| BRO-5529 each page's own link-preview card                                 | ported by BRO-5960               | found here, fixed in the SEO session (about, methodology, privacy)                                  |
| BRO-5399 soft-404 and inherited canonical                                  | already done                     | every page sets its own canonical; the 404 page is noindex with no canonical                        |
| BRO-5967 review markup against Google's snippet policy                     | already done                     | no Review or AggregateRating markup by design (README)                                              |
| BRO-5978 ItemList items with wrong schema types                            | already done                     | ItemList items are plain ListItem with name and url                                                 |
| BRO-5970 doubled brand in titles, sitemap lastmod, links to redirects      | already done                     | no doubled titles; lastmod is each product's latest review date; no redirects                       |
| BRO-5969 thin pages in the sitemap                                         | covered by BRO-5960              | categories need 2+ products to be indexed; product thresholds are an SEO-plan call                  |
| BRO-4481 noindex on not-found states                                       | already done                     | 404 page is noindex                                                                                 |
| BRO-4395 Open Graph image small enough for WhatsApp                        | already done                     | 61kB PNG                                                                                            |
| security headers (CSP, frame, nosniff, referrer, permissions)              | ported                           | Vercel sent HSTS only                                                                               |
| BRO-4575 / BRO-4949 / BRO-3049 layout at 320-414px                         | ported                           | header overflowed at 320 and 360px; cards and footer were fine                                      |
| 44px touch targets (2026-10-18)                                            | ported                           | header links were 20px tall; inline text links are exempt                                           |
| BRO-5624 and 2026-10-16 visible keyboard focus                             | already done                     | every tab stop on the homepage shows a focus ring                                                   |
| BRO-4294 inputs under 16px zoom iOS                                        | does not apply                   | no text inputs                                                                                      |
| BRO-4881 tier chip explained to every reader                               | ported (label); popover deferred | screen-reader label added; a tap/keyboard popover needs a design call (title tooltip is mouse-only) |
| BRO-5812 copy voice rules and guard                                        | ported                           | src/ was clean; one product line fixed; quotes exempt                                               |
| BRO-5262 emailed links act only on POST                                    | does not apply                   | no email actions                                                                                    |
| BRO-4525 scrub OAuth tokens from analytics                                 | does not apply                   | no sign-in                                                                                          |

Counts: 28 items. 6 ported (one in part), 1 partly covered by the new page-size guard, 10 already
done (one of them by BRO-5959), 1 ported by the SEO session BRO-5960 after this review found it,
1 left to BRO-5960's SEO plan, 1 left as an owner setting, 8 do not apply.

## Review 2026-11-16 (Broadway commits 2026-10-22 to 2026-11-16)

About 450 commits touched site code. Generic web items only.

| Broadway change                                                     | Verdict        | Why                                                                            |
| ------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------ |
| BRO-6553 dim gray text to WCAG AA, plus audit guard                 | already done   | muted text tokens are 5.1:1 or better on white                                 |
| BRO-6567 honor OS Increase Contrast                                 | does not apply | light theme with AA-or-better tokens; low value                                |
| 44px touch targets, global link rule                                | ported         | standalone "Full review" links were 16px tall; inline text links stay exempt   |
| BRO-6838 robots: allow AI crawlers                                  | already done   | robots.txt is `User-agent: * Allow: /`                                         |
| 0cbdfb131 escape JSON-LD                                            | already done   | `JsonLd` escapes `<`                                                           |
| Next 16 sitemap shards (BRO-6458)                                   | already done   | site is on Next 16.4                                                           |
| BRO-5984 same-origin PostHog /ingest proxy                          | watch          | needs a rewrite plus CSP change; low traffic, revisit if analytics gaps matter |
| BRO-6277 srcset variants, BRO-6562/8dfe9a7 OG image fixes           | does not apply | no raster images besides the Open Graph card                                   |
| BRO-7486 JS and HTML budgets                                        | already done   | page-size guard (largest page 425kB)                                           |
| BRO-7469, 7777984d3 phone list cards no longer balloon              | already done   | checked live at 320 and 390px: no overflow, no console errors                  |
| Focus rings (BRO-7422), SEO FAQ, thin-page, sitemap, schema commits | does not apply | show, venue and cast features this site lacks                                  |

Counts: 11 candidates. 1 ported, 5 already done, 1 watch, 4 do not apply. No commit carried a
`PORT-TECH:` line and no Linear card had the `port-tech` label.

## Review 2026-11-23 (Broadway commits 2026-11-16 to 2026-11-23)

About 13,500 commits, 65 of them by people or sessions in site code (the rest are data bots).
No commit carried a `PORT-TECH:` line and no Linear card had the `port-tech` label.

| Broadway change                                                              | Verdict        | Why                                                                                        |
| ---------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------ |
| BRO-5984 PostHog reverse proxy (last week's watch; Broadway done 2026-10-23) | ported         | ad blockers hid visits; events now go through `/ingest`, checked live (200 on event POSTs) |
| BRO-7734 regex lookbehind breaks Safari before 16.4                          | already done   | no lookbehind in src/                                                                      |
| BRO-7890 month-only review dates showed an invented day                      | already done   | the data validator only accepts full YYYY-MM-DD dates                                      |
| BRO-7724 history.replaceState inside React state updaters                    | does not apply | no history writes in src/                                                                  |
| BRO-7809 Sentry chunk-error filter                                           | does not apply | no Sentry                                                                                  |
| BRO-7680 market menu scrolls on phones                                       | does not apply | no market menu                                                                             |
| BRO-8057 Where to Sit 12px text floor and 44px summary                       | does not apply | seat-guide feature; 44px rule already ported                                               |
| StatGrid stretched tiles on theater pages (13f1ff03a)                        | does not apply | no theater pages or stat grid                                                              |
| BRO-8085 "London" in West End page titles                                    | does not apply | market-specific title rule                                                                 |
| BRO-8088 venue PerformingArtsTheater schema                                  | does not apply | Broadway-specific schema type                                                              |
| BRO-7140 screen-reader label on the phone star rating                        | does not apply | no reader ratings                                                                          |
| BRO-7852 Lighthouse regression alert                                         | does not apply | runner noise, no code change at Broadway                                                   |

Counts: 12 candidates. 1 ported, 2 already done, 9 do not apply, 0 watch.

## Review 2026-11-30 (Broadway commits 2026-11-23 to 2026-11-30)

568 commits touched site code, 64 of them by people or sessions (the rest are data bots).
No commit carried a `PORT-TECH:` line and no Linear card had the `port-tech` label.

| Broadway change                                                     | Verdict        | Why                                                                                 |
| ------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------- |
| BRO-8387 phone filter controls cramped (UX audit)                   | ported         | live check: sort labels 16-20px tall, category chips 42px; all 44px now             |
| BRO-8174 averages count finite numbers only (NaN, strings)          | already done   | the data validator only accepts integer scores 0-100                                |
| e39928e1b stat tile subtitles wrap instead of clipping              | does not apply | no stat tiles and no `truncate` in src/                                             |
| BRO-8155, BRO-8136, BRO-8147 serverless function size limits        | does not apply | static export, no functions                                                         |
| BRO-8238 turn off Vercel git deployments                            | does not apply | this site deploys from git on purpose; Broadway's deploy tooling is not ported      |
| BRO-8439 city in regional show titles                               | does not apply | market-specific title rule                                                          |
| BRO-8112 venue access facts and venue JSON-LD website               | does not apply | no venue pages                                                                      |
| BRO-8411 Australia in the market menu                               | does not apply | no market menu                                                                      |
| BRO-8463 "Skip to main content" does nothing on phones (open, Todo) | watch          | this site has no skip link; revisit once Broadway settles how its own should behave |

Counts: 9 candidates. 1 ported, 1 already done, 6 do not apply, 1 watch.

## Review 2026-12-07 (Broadway commits 2026-11-30 to 2026-12-07)

About 11,500 commits on Broadway main, 1,628 by people or sessions; 28 of those touched site code
(`src`, `public`, config). No commit carried a `PORT-TECH:` line and no Linear card had the
`port-tech` label. No open Broadway card on SEO, performance, accessibility, mobile or security.

| Broadway change                                                    | Verdict        | Why                                                                              |
| ------------------------------------------------------------------ | -------------- | -------------------------------------------------------------------------------- |
| BRO-8463 "Skip to main content" (last week's watch item, now Done) | ported         | live check: this site had no skip link; Broadway settled on a focusable `<main>` |
| BRO-8416 bundle size check (lazy chunks in My Shows, diary)        | does not apply | accounts features this site lacks                                                |
| BRO-8650 tour city picker poster fallback                          | does not apply | no tours or posters                                                              |
| BRO-8417 Australian Theatre footer link                            | does not apply | market-specific footer link                                                      |
| BRO-825, BRO-8802 /biz health tier and at-risk average             | does not apply | no commercial pages                                                              |
| BRO-8535 regional TodayTix links                                   | does not apply | no ticket links                                                                  |
| BRO-8056 homepage reads the per-show store (ISR)                   | does not apply | static export, no ISR                                                            |
| BRO-8843 diary page rating controls                                | does not apply | no accounts                                                                      |
| BRO-6836, BRO-8660, BRO-8701, BRO-8351 show art fixes              | does not apply | Broadway's poster pipeline; this site's photos follow docs/IMAGES.md             |

Counts: 9 candidates. 1 ported, 0 already done, 8 do not apply, 0 watch.

## Review 2026-12-14 (Broadway commits 2026-12-07 to 2026-12-14)

165 commits touched `src`, 18 by people or sessions outside data bots in site UI, plus config. No commit
carried a `PORT-TECH:` line and no Linear card had the `port-tech` label.

| Broadway change                                                                                                                                           | Verdict        | Why                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------- |
| BRO-7049 show-card text floor 12px (5649ca740, f8ba47c60)                                                                                                 | ported         | live check: tier label, review count, tier chip, award pill, category chip were 9-11px |
| d0901e0ad / 25f8e4683 multi-line clamps wrap a too-long word                                                                                              | ported         | product card, mini card and review quote clamps had no `break-words`; guard added      |
| BRO-9255 load gtag.js on first interaction                                                                                                                | does not apply | no Google Analytics here (PostHog only)                                                |
| BRO-8705 remove Vercel Web Analytics (PostHog covers it)                                                                                                  | does not apply | tiny script, no measured cost; removing it loses a count source, so left as is         |
| BRO-9240 stop shipping the show database to every page                                                                                                    | already done   | page-size guard: largest page 554kB, product data is not inlined                       |
| BRO-9176 hamburger visible on 320px phones                                                                                                                | already done   | no hamburger; header fits one row at 320px (live check, no sideways scroll)            |
| BRO-8963 / BRO-8971 replaceState rate limit                                                                                                               | does not apply | no history writes in src/                                                              |
| BRO-9111 "1 review" singular                                                                                                                              | does not apply | a product needs 3 verified reviews to be listed (smallest count is 3)                  |
| BRO-9289 AdSense slot, BRO-9170 Best of 2026, BRO-9116 app feeds, BRO-9115 Off-Off label, show-page redesign, sign-in, search, collections, footer signup | does not apply | Broadway features or markets this site lacks                                           |

Counts: 9 candidates (the last row groups features). 2 ported, 2 already done, 5 do not apply, 0 watch.
Open Broadway cards on the topic: BRO-9012 SEO audit (In Review) and BRO-8971 (In Review, replaceState,
does not apply) are not shipped yet. Next run: check BRO-9012.

## Review 2026-12-21 (Broadway commits 2026-12-14 to 2026-12-21)

First run covering the back end too. About 2,100 commits touched `src`, `public`, `vercel.json`, `scripts` or
`.github/workflows`; 150 site-code and 1,103 script/workflow commits were by people or sessions, screened by subject, with
the likely ones read in full. No commit carried a `PORT-TECH:` line and no Linear card had the `port-tech` label.

| Broadway change                                                                                                                                     | Verdict        | Why                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------- |
| BRO-9399 / BRO-8330 ScrapingBee permanently off                                                                                                     | ported         | plan cancelled Dec 24; repo secret empty, but cloud sessions hold the key and the ladder used it whenever set |
| BRO-9472 Critics' Take quotes no numbers                                                                                                            | ported         | 7 cards quoted ratings nothing checks; one range already wrong, one iFixit score with no review               |
| BRO-9426 Gemini retirement audit                                                                                                                    | ported (idea)  | this site had no check that `gpt-5.4` / `gemini-3.1-pro-preview` are still offered                            |
| BRO-9684 pull quotes cut off mid-sentence                                                                                                           | ported         | dry run over 56 live stored pages: 4 quotes stopped mid-sentence, 0 false hits                                |
| BRO-9684 setup sentences (point in the next sentence)                                                                                               | does not apply | came from newsletter Rave/Pan picks; the refresh asks for the verdict sentence                                |
| BRO-9418 / BRO-9435 quote-aware tag stripping                                                                                                       | does not apply | measured on 33 live review pages: differences only in footer data attributes, no article text or quote        |
| BRO-9639 script/CSS residue in review text                                                                                                          | already done   | `pageText()` and `articleParagraphs()` drop script, style and noscript                                        |
| BRO-9244 / BRO-9500 / BRO-9328 Internet Archive block, run breaker                                                                                  | does not apply | one archive lookup per unreadable page, 0-2 a run, no shared rate limiter to starve                           |
| BRO-9129 park repeat scoring refusals                                                                                                               | does not apply | last 4 daily runs dropped no review as unscored                                                               |
| BRO-9400 / BRO-9550 / BRO-9286 settle disputes by model vote                                                                                        | already done   | the daily caretaker adjudicates `modelsDisagree`; no human queue                                              |
| BRO-8950 Bright Data short-page retry                                                                                                               | does not apply | no Bright Data key in this repo's secrets                                                                     |
| BRO-8957 untracked ScrapingDog spend                                                                                                                | already done   | every run prints paid requests and searches (`usageSummary`)                                                  |
| BRO-9416 cron field checks, health for every scheduled task                                                                                         | does not apply | GitHub rejects bad cron; `health.yml` restarts a missed refresh                                               |
| BRO-9695 retired SearchAction, noindex guard                                                                                                        | already done   | no SearchAction markup here (live check)                                                                      |
| BRO-9012 SEO audit: meta description and title length                                                                                               | already done   | 40 live pages: titles at most 65 characters, descriptions 50-160                                              |
| BRO-9300 / BRO-9350 share image EXIF rotation, transparent art                                                                                      | does not apply | 260 product photos: none rotated by EXIF, none transparent                                                    |
| BRO-9645 sitemap lists a page only with rows                                                                                                        | already done   | category gate keeps empty categories out of the sitemap                                                       |
| BRO-9601 promo click counted twice                                                                                                                  | does not apply | no click events captured in `src/`                                                                            |
| BRO-9577 search critics, BRO-9578 app promotion, BRO-9645 New This Week, BRO-9366 pop-up test, Best of 2026, money, TodayTix, poller, Mail+ cookies | does not apply | Broadway features or sources this site lacks                                                                  |

Counts: 19 candidates (the last row groups features). 4 ported, 6 already done, 9 do not apply, 2 watch.
Watch next run: BRO-8968 (scraper workflow failures, In Review) and BRO-9426 (Gemini deprecations page parser, Todo).

## Review 2026-12-28 (Broadway commits 2026-12-21 to 2026-12-28)

About 12,700 commits on Broadway main; 1,046 script and workflow commits and about 110 site commits by people or sessions,
screened by subject, with the likely ones read. No commit carried a `PORT-TECH:` line and no Linear card had the `port-tech` label.

| Broadway change                                                  | Verdict        | Why                                                                                                                                        |
| ---------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| BRO-8721 / BRO-8829 Google's opaque result links                 | ported         | 87 of 118 results in a 40-search sample were hidden; most were siblings, but 2 of 80 known reviews were only there                         |
| BRO-9733 trim scraper spend                                      | ported (idea)  | cap assumed 30 credits a search, the bill says 5; 10-11 products a day got no search. Dry run on 8 of them: 17 verified reviews, against 4 |
| BRO-9733 one answer for a repeated search                        | does not apply | answers are cached per run; the deliberate repeat stays, because 19 of 73 empty answers had results when asked again                       |
| BRO-9840 / BRO-9844 review-loss alarm                            | ported         | nothing here noticed reviews vanishing; the last 50 data commits lost none                                                                 |
| BRO-9840 report jobs that run out of time                        | already done   | the refresh alert covers `cancelled()`; one cancelled refresh since launch                                                                 |
| BRO-10025 quotes cut at an abbreviation                          | does not apply | 2,195 stored quotes checked: none end on an abbreviation                                                                                   |
| BRO-9708 / BRO-10066 / BRO-10032 another story's stars           | does not apply | 136 rated review pages read: of 78 that name what they rated, none named another product                                                   |
| BRO-9312 / BRO-10079 implausible dates, time zones               | already done   | dates come from JSON-LD, cut to the day, and must fall between launch and today                                                            |
| BRO-9778 one address in several spellings                        | already done   | `urlKey()` ignores http, www, query and trailing slash                                                                                     |
| BRO-9418 / BRO-9899 leaked markup and tag footers in review text | does not apply | page text is stripped per block and quotes are matched word for word                                                                       |
| BRO-9875 newer model versions                                    | already done   | the weekly key check flags a retired model                                                                                                 |
| BRO-8968 shallow fetch breaks a push                             | does not apply | only the final `git pull --rebase` touches main, and every daily push landed                                                               |
| BRO-9919 translated page crashes                                 | does not apply | live test: home, category and product pages survive replaced text, then two link clicks                                                    |
| BRO-9800 links prefetch before the page has loaded               | already done   | live check at 390px: no page-data request before load on home, best and product pages                                                      |
| BRO-9800 / BRO-9805 picture weight on 3x phones                  | already done   | live check at 3x: 19-87kB of pictures per page                                                                                             |
| BRO-9798 pill text off-center                                    | already done   | pills are `inline-flex items-center`; vertical offset 0 in a live check                                                                    |
| BRO-9807 structured data escaped in one helper                   | already done   | `JsonLd` escapes `<`                                                                                                                       |
| BRO-9927 ignore every copy of .env                               | already done   | `.gitignore` has `.env*`                                                                                                                   |
| BRO-9985 has Google read the sitemap                             | watch          | needs `data/search-console.json`, which does not exist yet (docs/SEARCH-CONSOLE.md setup)                                                  |
| BRO-10082 content-check every live review                        | already done   | the weekly audit re-reads every published review                                                                                           |

Counts: 20 candidates. 3 ported, 10 already done, 6 do not apply, 1 watch.
Also fixed, found by the live check and not a port: PostHog's settings file answered 404 on every page because of the trailing slash.
Watch next run: BRO-9985 (above), BRO-6866 (scraper workflow failures, Todo) and BRO-9733 (next savings, reopens 2027-01-05).
