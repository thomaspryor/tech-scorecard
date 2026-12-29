# Search Console data

**Search data is private. Never commit it to this public repo, or paste it into an issue, PR, commit message or page.**
That includes any `data/search-console.json`. The original public reporting workflow (`search-console.yml`, PR 90) was
removed on 2026-12-29 at the owner's request; do not bring it back.

## Where it lives (set up 2026-12-29)

- A private repo, `thomaspryor/tech-scorecard-search`, runs its own `search-console.yml`. It signs in to Google with no
  stored key (GitHub's short-lived identity, Workload Identity Federation) as a read-only service account. Google trusts
  only that private repo's workflow on `main`. Reports are kept as private GitHub Actions artifacts there, not committed.
- That workflow is switched off until Google accepts the service account as a Restricted user on the Search Console
  property. On 2026-12-29 Google answered "email not found", a known Google issue that usually clears on its own.
- Meanwhile a weekly export runs on the owner's Mac and saves the report there. Cloud sessions cannot read it.

The report uses this schema: `site`, `fetchedAt`, `window` (28 days ending 3 days ago), `totals` and `previousWindow`
(clicks, impressions, ctr, position), `daily`, `queries` (top 100), `pages` (top 250) and `history` (weekly totals).

## Reading it from a session

A session needs the private repo attached to read its artifacts. If it is not, say so in one line and carry on with
the public checks (build output, sitemap, live pages). Summarize trends in words in your reply; keep the numbers out of
anything public.
