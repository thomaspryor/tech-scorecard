# Search Console data

**Search data is private. Never commit it to this public repo, or paste it into an issue, PR, commit message or page.**
That includes any `data/search-console.json`. The original public reporting workflow (`search-console.yml`, PR 90) was
removed on 2026-12-29 at the owner's request; do not bring it back.

## Where it lives (set up 2026-12-29)

- A private repo, `thomaspryor/tech-scorecard-search`, runs its own `search-console.yml`. It signs in to Google with no
  stored key (GitHub's short-lived identity, Workload Identity Federation) as a read-only service account. Google trusts
  only that private repo's workflow on `main`. Reports are kept as private GitHub Actions artifacts there, not committed.
- It runs every Monday at 07:27 UTC. Google accepted the service account on 2026-12-30 and the first run succeeded that
  day. The Mac fallback export is paused.
- Cloud sessions cannot download artifacts (GitHub serves them from a storage host the cloud network blocks), so since
  2026-12-31 each run also saves the latest report to `reports/search-console.json` on the private repo's `reports`
  branch. The first run to do so is Monday 2027-01-04.

The report uses this schema: `site`, `fetchedAt`, `window` (28 days ending 3 days ago), `totals` and `previousWindow`
(clicks, impressions, ctr, position), `daily`, `queries` (top 100), `pages` (top 250) and `history` (weekly totals).

## Reading it from a session

Read the latest report with
`gh api 'repos/thomaspryor/tech-scorecard-search/contents/reports/search-console.json?ref=reports' -H 'Accept: application/vnd.github.raw'`.
A session needs the private repo attached for that. If it is not, say so in one line and carry on with
the public checks (build output, sitemap, live pages). Summarize trends in words in your reply; keep the numbers out of
anything public.
