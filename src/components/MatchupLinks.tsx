import Link from 'next/link';
import type { Matchup } from '@/lib/compare';

/** Pill links to comparison pages. */
export function MatchupLinks({ items }: { items: Matchup[] }) {
  return (
    <ul className="flex flex-wrap gap-2 text-sm">
      {items.map((m) => (
        <li key={m.slug}>
          <Link
            href={`/compare/${m.slug}/`}
            className="inline-flex min-h-11 items-center rounded-full border border-line px-4 hover:border-ink"
          >
            {m.a.name} vs {m.b.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}
