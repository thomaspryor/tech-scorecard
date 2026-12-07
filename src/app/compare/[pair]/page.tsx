import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getScoreTier } from '@/config/score-buckets';
import type { ScoredProduct } from '@/lib/data';
import { formatDate, formatPrice } from '@/lib/format';
import {
  getMatchup,
  getMatchups,
  matchupCopy,
  MIN_SPEC_ROWS,
  specRows,
  tally,
  TIE_WITHIN,
  type Matchup,
} from '@/lib/compare';
import { ProductImage, ScoreBadge } from '@/components/product-cards';
import { JsonLd } from '@/components/JsonLd';
import { MatchupLinks } from '@/components/MatchupLinks';
import { abs, breadcrumbLd, clip, fitTitle, socialMeta } from '@/lib/seo';

type Params = { pair: string };

const MORE_LIMIT = 8;
/** Outlet rows shown before "Show all": enough to see the pattern without a wall of numbers on a phone. */
const TABLE_FIRST = 6;

export function generateStaticParams(): Params[] {
  return getMatchups().map((m) => ({ pair: m.slug }));
}

function verdict(m: Matchup): string {
  const sa = Math.round(m.a.criticScore);
  const sb = Math.round(m.b.criticScore);
  if (sa === sb) return `Critics rate them the same: ${sa} each.`;
  const [hi, lo] = sa > sb ? [m.a, m.b] : [m.b, m.a];
  const scores = `${shortName(hi)} ${Math.round(hi.criticScore)}, ${shortName(lo)} ${Math.round(lo.criticScore)}.`;
  if (Math.abs(sa - sb) <= TIE_WITHIN) return `Critics rate them about the same: ${scores}`;
  return `Critics rate the ${hi.name} higher: ${scores}`;
}

function priceLine(m: Matchup): string | null {
  const pa = m.a.launchPrice;
  const pb = m.b.launchPrice;
  if (pa == null || pb == null) return null;
  const gap = Math.round(Math.abs(pa - pb));
  if (gap < 10) return 'They launched at the same price.';
  const [dear, cheap] = pa > pb ? [m.a, m.b] : [m.b, m.a];
  return `The ${dear.name} cost ${formatPrice(gap)} more than the ${cheap.name} at launch.`;
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const m = getMatchup((await params).pair);
  if (!m) return {};
  const titles = [
    `${m.a.name} vs ${m.b.name}: critic scores compared`,
    `${shortName(m.a)} vs ${shortName(m.b)}: critic scores compared`,
    `${shortName(m.a)} vs ${shortName(m.b)}: critic scores`,
    `${m.a.name} vs ${m.b.name}`,
    `${shortName(m.a)} vs ${shortName(m.b)}`,
  ];
  // The answer leads the snippet: the score verdict, then the first line of "Which should you get" when there is one.
  const answer = matchupCopy(m.slug)?.whichToGet.split(/(?<=\.)\s/)[0];
  const description = clip(
    `${verdict(m)} ${answer ?? `${m.shared.length} outlets reviewed both; see how each scored them.`}`,
    158,
  );
  const url = `/compare/${m.slug}/`;
  return {
    title: fitTitle(titles),
    description,
    alternates: { canonical: url },
    ...socialMeta(titles[0], description, url),
  };
}

export default async function ComparePage({ params }: { params: Promise<Params> }) {
  const m = getMatchup((await params).pair);
  if (!m) notFound();
  const path = `/compare/${m.slug}/`;
  const t = tally(m);
  const price = priceLine(m);
  // Other comparisons with either product, then the rest of the category, most shared outlets first.
  const ids = new Set([m.a.id, m.b.id]);
  const others = getMatchups().filter((x) => x.slug !== m.slug && x.a.category === m.a.category);
  const more = [
    ...others.filter((x) => ids.has(x.a.id) || ids.has(x.b.id)),
    ...others.filter((x) => !ids.has(x.a.id) && !ids.has(x.b.id)),
  ].slice(0, MORE_LIMIT);
  const reviews = m.a.reviewCount + m.b.reviewCount;
  const specs = specRows(m);
  const words = matchupCopy(m.slug);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-4 pt-6 sm:px-6">
      <JsonLd
        data={[
          breadcrumbLd([
            { name: 'Home', path: '/' },
            { name: 'Compare', path: '/compare/' },
            { name: `${m.a.name} vs ${m.b.name}`, path },
          ]),
          {
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            name: `${m.a.name} vs ${m.b.name}`,
            url: abs(path),
            about: [
              { '@type': 'Thing', name: m.a.name },
              { '@type': 'Thing', name: m.b.name },
            ],
          },
        ]}
      />
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-ink-faint">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        <span className="mx-2">/</span>
        <Link href="/compare/" className="hover:text-ink">
          Compare
        </Link>
        <span className="mx-2">/</span>
        <span className="text-ink">
          {shortName(m.a)} vs {shortName(m.b)}
        </span>
      </nav>

      <h1 className="text-2xl font-extrabold leading-tight sm:text-4xl sm:leading-10">
        {m.a.name} vs {m.b.name}
      </h1>
      <p className="mt-2 text-ink-muted">Critic scores compared, from {reviews} professional reviews.</p>

      {/* The answer first: the score verdict, then which to get and what differs, written from the reviews */}
      <section className="card mt-5 p-4 sm:p-5" aria-labelledby="which">
        <h2 id="which" className="section-label">
          {m.kind === 'generations' ? 'Should you upgrade?' : 'Which should you get?'}
        </h2>
        <p className="mt-2 text-lg font-bold leading-snug text-ink">{verdict(m)}</p>
        {price && <p className="mt-1 text-sm text-ink-muted">{price}</p>}
        {words && <p className="mt-3 leading-relaxed text-ink">{words.whichToGet}</p>}
        {words && (
          <>
            <h3 className="section-label mt-4">Key differences</h3>
            <ul className="mt-2 space-y-1.5 text-sm leading-relaxed">
              {words.differences.map((d) => (
                <li key={d} className="flex gap-2">
                  <span className="text-ink-faint" aria-hidden="true">
                    •
                  </span>
                  <span>{d}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-ink-faint">
              Summarized from the {reviews} published reviews below and checked against them by a second AI model. We do
              not test products ourselves.{' '}
              <Link href="/methodology/" className="underline underline-offset-2 hover:text-ink">
                How this works
              </Link>
            </p>
          </>
        )}
      </section>

      {/* The two products */}
      <section className="mt-4 grid grid-cols-2 gap-3 sm:gap-4" aria-label="The two products">
        <ProductSide product={m.a} />
        <ProductSide product={m.b} />
      </section>

      {/* Head to head */}
      <section className="card mt-4 p-4 sm:p-6" aria-labelledby="h2h">
        <h2 id="h2h" className="section-label">
          Head to head
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-ink">
          {m.shared.length} outlets reviewed both. {t.a} scored the {m.a.name} higher, {t.b} the {m.b.name}
          {t.tie > 0 ? `, and ${t.tie} gave them the same score` : ''}.
        </p>
        <SplitBar a={t.a} tie={t.tie} b={t.b} nameA={shortName(m.a)} nameB={shortName(m.b)} />

        <table className="mt-4 w-full table-fixed text-sm">
          <ScoreCols />
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-faint">
              <th className="py-2 pr-2 font-medium">Outlet</th>
              <th className="px-1 py-2 text-center font-medium leading-tight">{shortName(m.a)}</th>
              <th className="px-1 py-2 text-center font-medium leading-tight">{shortName(m.b)}</th>
            </tr>
          </thead>
          <tbody>
            <ScoreRows rows={m.shared.slice(0, TABLE_FIRST)} names={{ a: m.a.name, b: m.b.name }} />
          </tbody>
        </table>
        {m.shared.length > TABLE_FIRST && (
          <details className="group">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-brand-ink underline underline-offset-2 group-open:hidden">
              Show all {m.shared.length} outlets
            </summary>
            <table className="w-full table-fixed text-sm">
              <ScoreCols />
              <thead className="sr-only">
                <tr>
                  <th>Outlet</th>
                  <th>{m.a.name}</th>
                  <th>{m.b.name}</th>
                </tr>
              </thead>
              <tbody>
                <ScoreRows rows={m.shared.slice(TABLE_FIRST)} names={{ a: m.a.name, b: m.b.name }} />
              </tbody>
            </table>
          </details>
        )}
        <p className="mt-3 text-xs text-ink-faint">
          Scores are each outlet&apos;s rating on our 100-point scale. Tap a score to read the review.{' '}
          <Link href="/methodology/" className="underline underline-offset-2 hover:text-ink">
            How scores work
          </Link>
        </p>
      </section>

      {/* What critics said */}
      <section className="mt-4 grid gap-4 sm:grid-cols-2">
        <Said product={m.a} />
        <Said product={m.b} />
      </section>

      {specs.length >= MIN_SPEC_ROWS && (
        <section className="card mt-4 p-4 sm:p-6" aria-labelledby="specs">
          <h2 id="specs" className="section-label">
            Specs side by side
          </h2>
          <table className="mt-3 w-full table-fixed text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-faint">
                <th className="w-1/4 py-2 pr-2 font-medium">Spec</th>
                <th className="py-2 pr-2 font-medium">{shortName(m.a)}</th>
                <th className="py-2 font-medium">{shortName(m.b)}</th>
              </tr>
            </thead>
            <tbody>
              {specs.map((row) => (
                <tr key={row.label} className="border-b border-line align-top last:border-0">
                  <th scope="row" className="py-2.5 pr-2 text-left text-xs font-medium text-ink-faint">
                    {row.label}
                  </th>
                  <td className="break-words py-2.5 pr-2 text-ink">{row.a}</td>
                  <td className="break-words py-2.5 text-ink">{row.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-ink-faint">
            Only specs listed for both are shown. Full specs are on each product&apos;s page.
          </p>
        </section>
      )}

      {more.length > 0 && (
        <section className="mt-10" aria-labelledby="more">
          <h2 id="more" className="mb-3 text-lg font-bold">
            More comparisons
          </h2>
          <MatchupLinks items={more} />
          <p className="mt-3 text-sm">
            <Link href="/compare/" className="font-semibold text-brand-ink underline underline-offset-2">
              All comparisons
            </Link>
          </p>
        </section>
      )}
    </div>
  );
}

/**
 * Column headers have little room: drop the brand when the name starts with it, unless what is left would not stand
 * alone ("15" for the OnePlus 15, "Watch Series 12" for the Apple Watch, "360" for the Beats 360).
 */
function shortName(p: ScoredProduct): string {
  if (!p.name.startsWith(`${p.brand} `)) return p.name;
  const rest = p.name.slice(p.brand.length + 1);
  if (/^\d/.test(rest) || rest.length < 5 || /^(watch|buds|pad|phone|tv|headphones?|earbuds)\b/i.test(rest))
    return p.name;
  return rest;
}

function ProductSide({ product }: { product: ScoredProduct }) {
  const tier = getScoreTier(product.criticScore);
  const price = formatPrice(product.launchPrice);
  return (
    <Link href={`/product/${product.slug}/`} className="card flex min-w-0 flex-col p-3 hover:border-ink sm:p-4">
      <div className="overflow-hidden rounded-lg border border-line">
        <ProductImage product={product} className="aspect-4/3 w-full" />
      </div>
      <p className="mt-3 text-sm font-bold leading-snug text-ink wrap-break-word hyphens-auto sm:text-base">
        {product.name}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <ScoreBadge score={product.criticScore} size="sm" />
        <div className="min-w-0">
          <p className={`text-sm font-bold leading-tight ${tier.textClass}`}>{tier.label}</p>
          <p className="text-xs text-ink-faint">{product.reviewCount} reviews</p>
        </div>
      </div>
      <dl className="mt-3 space-y-0.5 text-xs text-ink-muted">
        {price && (
          <div>
            <dt className="inline">Launch price </dt>
            <dd className="inline font-medium text-ink">{price}</dd>
          </div>
        )}
        <div>
          <dt className="inline">Released </dt>
          <dd className="inline font-medium text-ink">{formatDate(product.releaseDate)}</dd>
        </div>
      </dl>
      <span className="mt-auto pt-3 text-xs font-semibold text-brand-ink">All reviews →</span>
    </Link>
  );
}

function ScoreCols() {
  return (
    <colgroup>
      <col />
      <col className="w-[30%] sm:w-28" />
      <col className="w-[30%] sm:w-28" />
    </colgroup>
  );
}

function ScoreRows({ rows, names }: { rows: Matchup['shared']; names: { a: string; b: string } }) {
  return rows.map((s) => (
    <tr key={s.a.outletId} className="border-b border-line">
      <th scope="row" className="truncate py-2.5 pr-2 text-left font-medium text-ink">
        {s.a.outlet.name}
      </th>
      <ScoreCell review={s.a} product={names.a} wins={s.a.score > s.b.score} />
      <ScoreCell review={s.b} product={names.b} wins={s.b.score > s.a.score} />
    </tr>
  ));
}

function ScoreCell({
  review,
  product,
  wins,
}: {
  review: ScoredProduct['reviews'][number];
  product: string;
  wins: boolean;
}) {
  return (
    <td className="px-1 py-1 text-center">
      <a
        href={review.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${review.outlet.name} review of the ${product}: ${review.score} (opens in a new tab)`}
        className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2 tabular-nums ${
          wins ? 'bg-score-great/15 font-bold text-score-great' : 'text-ink-muted hover:text-ink'
        }`}
      >
        {review.score}
      </a>
    </td>
  );
}

function SplitBar({ a, tie, b, nameA, nameB }: { a: number; tie: number; b: number; nameA: string; nameB: string }) {
  const total = a + tie + b;
  return (
    <div className="mt-3" aria-hidden="true">
      <div className="flex justify-between gap-3 text-xs font-semibold">
        <span className="flex items-center gap-1.5 text-ink">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-ink" />
          {nameA}: {a}
        </span>
        {tie > 0 && <span className="text-ink-faint">Tied: {tie}</span>}
        <span className="flex items-center gap-1.5 text-right text-ink">
          {nameB}: {b}
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-brand" />
        </span>
      </div>
      <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-line">
        <div className="bg-ink" style={{ width: `${(a / total) * 100}%` }} />
        <div className="bg-ink-faint/40" style={{ width: `${(tie / total) * 100}%` }} />
        <div className="bg-brand" style={{ width: `${(b / total) * 100}%` }} />
      </div>
    </div>
  );
}

function Said({ product }: { product: ScoredProduct }) {
  return (
    <div className="card p-5">
      <h2 className="text-base font-bold text-ink">What critics said about the {product.name}</h2>
      <h3 className="section-label mt-3 text-score-great">What critics loved</h3>
      <ul className="mt-2 space-y-1.5 text-sm leading-relaxed">
        {product.loved.map((x) => (
          <li key={x} className="flex gap-2">
            <span className="text-score-great" aria-hidden="true">
              +
            </span>
            <span>{x}</span>
          </li>
        ))}
      </ul>
      <h3 className="section-label mt-4 text-score-skip">Common gripes</h3>
      <ul className="mt-2 space-y-1.5 text-sm leading-relaxed">
        {product.gripes.map((x) => (
          <li key={x} className="flex gap-2">
            <span className="text-score-skip" aria-hidden="true">
              −
            </span>
            <span>{x}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
