import type { ScoredReview } from '@/lib/engine';
import { formatDate, formatShortDate } from '@/lib/format';
import { OutletTierChip, ScoreBadge } from './product-cards';
import { ListSort } from './ListSort';

/** Quotes longer than this start clamped to three lines with a "more" toggle. */
const LONG_QUOTE = 150;

/** One review, in Broadway Scorecard's compact row: score, outlet line, then "Critic: quote · rating · date". */
export function ReviewRow({ review }: { review: ScoredReview }) {
  const long = review.excerpt.length > LONG_QUOTE;
  const toggleId = `more-${review.outletId}-${review.date}`;
  return (
    <article className="flex gap-3 py-4 sm:gap-4">
      <ScoreBadge score={review.score} size="review" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-bold leading-snug">{review.outlet.name}</span>
            <OutletTierChip tier={review.outlet.tier} />
            {review.editorsChoice && (
              <span
                className="rounded-sm bg-amber-100 px-1.5 py-px text-xs font-semibold text-amber-800"
                title="The outlet's own award badge, such as Editors' Choice, Best Buy or Recommended"
              >
                ★ Outlet award
              </span>
            )}
          </div>
          <a
            href={review.url}
            target="_blank"
            rel="noopener noreferrer"
            className="-my-3 -mr-3 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center text-brand-ink hover:text-ink"
            aria-label={`Read full review from ${review.outlet.name}${review.critic ? ` by ${review.critic}` : ''} (opens in new tab)`}
          >
            <svg
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
              />
            </svg>
          </a>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3">
          {long && (
            <input
              type="checkbox"
              id={toggleId}
              className="peer sr-only sm:hidden"
              aria-label={`Show the full quote from ${review.outlet.name}`}
            />
          )}
          <p
            className={`w-full break-words leading-relaxed text-ink ${long ? 'line-clamp-3 peer-checked:line-clamp-none sm:line-clamp-none' : ''}`}
          >
            {review.critic && <span className="font-semibold text-brand-ink">{review.critic.trim()}: </span>}
            &ldquo;{review.excerpt}&rdquo;
          </p>
          <p className="mt-1 text-sm text-ink-faint">
            {review.rating ? (
              <span
                className="font-medium text-ink-muted"
                title={
                  review.scoreBand
                    ? `A ${review.rating} rating means ${review.scoreBand[0]}-${review.scoreBand[1]}; placed at ${review.score} ${review.scoredFromFullText === false ? 'from the quoted verdict (full article unavailable)' : 'by reading the review'}`
                    : undefined
                }
              >
                Rated {review.rating}
              </span>
            ) : (
              <span title="This outlet does not publish a score; we scored the review's verdict from its text.">
                Scored from text
              </span>
            )}
            {' · '}
            <time dateTime={review.date} title={formatDate(review.date)} className="whitespace-nowrap">
              {formatShortDate(review.date)}
            </time>
          </p>
          {long && (
            <label
              htmlFor={toggleId}
              aria-hidden="true"
              className="-my-2 ml-auto inline-flex min-h-11 cursor-pointer items-center rounded-sm text-sm font-semibold text-brand-ink hover:underline peer-checked:hidden peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink sm:hidden"
            >
              more
            </label>
          )}
        </div>
        {review.note && <p className="mt-1 text-xs italic text-ink-faint">{review.note}</p>}
      </div>
    </article>
  );
}

const VISIBLE = 5;

/**
 * The reviews, rendered once in score order (`reviews` arrives sorted by score). ListSort re-orders them
 * when the date radio is picked, keeping the first VISIBLE in view and the rest in the fold.
 */
export function ReviewList({ reviews, id, dateRadioId }: { reviews: ScoredReview[]; id: string; dateRadioId: string }) {
  const dateRank = new Map(
    [...reviews].sort((a, b) => b.date.localeCompare(a.date) || b.score - a.score).map((r, i) => [r, i] as const),
  );
  const row = (r: ScoredReview, i: number) => (
    <div
      key={`${r.outletId}|${r.url}`}
      className="border-b border-line last:border-b-0"
      data-o-score={i}
      data-o-date={dateRank.get(r)}
    >
      <ReviewRow review={r} />
    </div>
  );
  // Folding away a single review saves nothing, so a list one longer than VISIBLE shows in full.
  const shown = reviews.length > VISIBLE + 1 ? VISIBLE : reviews.length;
  const rest = reviews.slice(shown);
  return (
    <div>
      <div id={`${id}-head`}>{reviews.slice(0, shown).map(row)}</div>
      {rest.length > 0 && (
        <details className="more">
          <summary className="mt-2 cursor-pointer rounded-xl border border-line bg-surface-overlay py-3 text-center text-sm font-semibold text-brand-ink hover:border-line-strong">
            <span className="more-closed">Show {rest.length} more reviews ▾</span>
            <span className="more-open">Show fewer ▴</span>
          </summary>
          <div id={`${id}-rest`}>{rest.map((r, i) => row(r, i + shown))}</div>
        </details>
      )}
      <ListSort
        listId={`${id}-head`}
        dateRadioId={dateRadioId}
        fold={rest.length ? { id: `${id}-rest`, visible: shown } : undefined}
      />
    </div>
  );
}
