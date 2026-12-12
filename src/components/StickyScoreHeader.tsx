'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getScoreTier } from '@/config/score-buckets';

/**
 * Slim bar pinned under the site header once the reader scrolls past the top card:
 * back arrow, small score square and product name. Same idea as Broadway Scorecard's show pages.
 */
export function StickyScoreHeader({
  title,
  score,
  backHref,
  backLabel,
  showAfterPx = 260,
}: {
  title: string;
  score: number | null;
  backHref: string;
  backLabel: string;
  showAfterPx?: number;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        setVisible(window.scrollY > showAfterPx);
        ticking = false;
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [showAfterPx]);

  if (!visible) return null;
  const rounded = score == null ? null : Math.round(score);
  const tier = rounded == null ? null : getScoreTier(rounded);

  return (
    <div className="fixed inset-x-0 top-16 z-20 border-b border-line bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-1.5 sm:px-6">
        <Link
          href={backHref}
          className="-ml-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center text-ink-faint hover:text-ink"
          aria-label={backLabel}
        >
          <svg
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </Link>
        {rounded != null && tier && (
          <div
            className={`score-badge ${tier.badgeClass} h-8 w-8 rounded-lg text-sm`}
            role="img"
            aria-label={`Score ${rounded}, ${tier.label}`}
          >
            {rounded}
          </div>
        )}
        <p className="truncate text-sm font-semibold text-ink">{title}</p>
      </div>
    </div>
  );
}
