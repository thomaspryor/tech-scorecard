# Tech Scorecard

Static Next.js site (`output: 'export'`) that combines professional tech reviews into one critic score. Production: https://www.thetechscorecard.com. Sister project: Broadway Scorecard (`thomaspryor/Broadwayscore`); tier names are shared, cutoffs are not (see below).

## Who you work for

The owner is not technical and does not review code, read diffs, or merge PRs. The whole system is meant to run on its own. Never ask them to review, approve, merge, run a command, or open a settings page. If something needs a human decision, ask in one plain-English sentence with your recommendation.

## Finishing work (do all of it, unprompted)

1. Run `npm run check` and `npm run build` before pushing. Look at any visual change (screenshot or generated image) yourself.
2. Push a branch, open a PR, wait for CI and the Vercel preview to go green, fix anything red.
3. Merge it yourself (squash) once green. Do not leave a draft or "waiting on review". This overrides the default of leaving PRs as drafts.
4. Confirm the production deploy is READY on Vercel, not just that GitHub passed.
5. Report in plain English: what changed, what the owner will see, anything they need to do (usually nothing). No PR jargon.
6. For anything beyond a trivial edit, run `/ship-check` before pushing, then `/what-else` and `/wrap-up` at the end. `/plan-review`, `/second-opinion`, `/did-it-work`, `/right-problem`, `/plan-tasks` and `/last30days` are here too (`.claude/commands/`, `.claude/skills/`, copied from Broadwayscore since cloud sessions only see a repo's own `.claude/`). A daily job (`sync-claude-skills.yml`) keeps the copies current; edit them in Broadwayscore, not here. The synced list is in `scripts/lib/claude-sync.js`.
7. Your last line is always one of: `SAFE TO ARCHIVE`, `KEEP OPEN: <what you wait on>`, or `ACTION NEEDED FROM YOU: <one sentence>`. Use SAFE TO ARCHIVE only when it is merged, live and verified.

## Automation

Nothing here waits on a person. The daily refresh adds reviews and launches (with photos) and backfills up to 3 older products a day into thin categories (docs/PIPELINE.md, "Backfill"; never add products by hand); `dependabot-merge.yml` merges green dependency updates; `health.yml` checks keys and re-reads every published review weekly and restarts a missed daily refresh; a scheduled "Tech Scorecard daily caretaker" session follows docs/CARETAKER.md every evening (failed runs, stuck PRs, model disagreements, health issues). Anything new that would need a human step gets automated or added to CARETAKER.md.

## Rules

- Never publish unverified review scores or quotes. Every review links to the original (see `/methodology`).
- Product photos follow docs/IMAGES.md (official press photos, credited). A missing photo never blocks a product's reviews; the refresh keeps looking.
- Score tiers live in `src/config/score-buckets.ts`; Critical Gold starts at 90 (tiers 90/80/70/60, recalibrated 2026-10-26 from the score distribution).
- No new visible elements on pages (lines, badges, blocks, buttons) unless the owner asked for them. Removed 2026-12-12 for this reason: sub-lines under the score (published/text counts, latest review date, "early score"), the "Where critics agree and disagree" block, and the gold "From the manufacturer" button and the "Image: <brand>, retouched" caption under photos. Gold buttons are only for links that earn affiliate revenue.
- Share images: product pages have a generated card at `src/app/product/[slug]/opengraph-image.tsx`. Messaging apps cache previews per URL, so test with `?v=N` on the link.
- SEO notes: docs/SEO-PLAN.md. Weekly Google Search Console data lands in `data/search-console.json` (docs/SEARCH-CONSOLE.md); read it before SEO work. Data changes run `npm run validate` first.

## Keep this file under 100 lines

Add new rules here only if they change what a future session does.
