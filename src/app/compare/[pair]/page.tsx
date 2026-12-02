import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getScoreTier } from '@/config/score-buckets';
import type { ScoredProduct } from '@/lib/data';
import { formatDate, formatPrice } from '@/lib/format';
import { getMatchup, getMatchups, tally, TIE_WITHIN, type Matchup } from '@/lib/compare';
import { ProductImage, ScoreBadge } from '@/components/product-cards';
import { JsonLd } from '@/components/JsonLd';
import { abs, breadcrumbLd, clip, fitTitle, socialMeta } from '@/lib/seo';

type Params = { pair: string };

export function generateStaticParams(): Params[] {
  return getMatchups().map((m) => ({ pair: m.slug }));
}

function verdict(m: Matchup): string {
  const sa = Math.round(m.a.criticScore);
  const sb = Math.round(m.b.criticScore);
  if (Math.abs(sa - sb) <= TIE_WITHIN)
    return sa === sb
      ? `Critics rate them the same: ${sa} each.`
      : `Critics rate them about the same: ${Math.max(sa, sb)} to ${Math.min(sa, sb)}.`;
  const [hi, lo] = sa > sb ? [m.a, m.b] : [m.b, m.a];
  return `Critics rate the ${hi.name} higher, ${Math.round(hi.criticScore)} to ${Math.round(lo.criticScore)}.`;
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
    `${m.a.name} vs ${m.b.name}: critic scores`,
    `${m.a.name} vs ${m.b.name}`,
  ];
  const description = clip(
    `${verdict(m)} ${m.shared.length} outlets reviewed both; see how each scored them, with links to every review.`,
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
  const more = getMatchups().filter((x) => x.slug !== m.slug && x.a.category === m.a.category);
  const reviews = m.a.reviewCount + m.b.reviewCount;

  return (
    <div className="mx-auto max-w-3xl px-4 pb-4 pt-6 sm:px-6">
      <JsonLd
        data={[
          breadcrumbLd([
            { name: 'Home', path: '/' },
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
        <span className="text-ink">Compare</span>
      </nav>

      <h1 className="text-2xl font-extrabold leading-tight sm:text-4xl sm:leading-10">
        {m.a.name} vs {m.b.name}
      </h1>
      <p className="mt-2 text-ink-muted">Critic scores compared, from {reviews} professional reviews.</p>

      {/* The two products */}
      <section className="mt-5 grid grid-cols-2 gap-3 sm:gap-4">
        <ProductSide product={m.a} />
        <ProductSide product={m.b} />
      </section>

      {/* Verdict */}
      <section className="card mt-4 p-4 sm:p-5">
        <h2 className="section-label">The short version</h2>
        <p className="mt-2 text-lg font-bold leading-snug text-ink">{verdict(m)}</p>
        {price && <p className="mt-1 text-sm text-ink-muted">{price}</p>}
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
        <SplitBar a={t.a} tie={t.tie} b={t.b} />

        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-faint">
              <th className="py-2 pr-2 font-medium">Outlet</th>
              <th className="w-20 px-1 py-2 text-center font-medium sm:w-28">{shortName(m.a)}</th>
              <th className="w-20 px-1 py-2 text-center font-medium sm:w-28">{shortName(m.b)}</th>
            </tr>
          </thead>
          <tbody>
            {m.shared.map((s) => (
              <tr key={s.a.outletId} className="border-b border-line last:border-0">
                <td className="py-2.5 pr-2 font-medium text-ink">{s.a.outlet.name}</td>
                <ScoreCell review={s.a} wins={s.a.score > s.b.score} />
                <ScoreCell review={s.b} wins={s.b.score > s.a.score} />
              </tr>
            ))}
          </tbody>
        </table>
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

      {more.length > 0 && (
        <section className="mt-10" aria-labelledby="more">
          <h2 id="more" className="mb-3 text-lg font-bold">
            More comparisons
          </h2>
          <ul className="flex flex-wrap gap-2 text-sm">
            {more.map((x) => (
              <li key={x.slug}>
                <Link
                  href={`/compare/${x.slug}/`}
                  className="inline-flex min-h-11 items-center rounded-full border border-line px-4 hover:border-ink"
                >
                  {x.a.name} vs {x.b.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Column headers have little room: drop the brand when the name starts with it. */
function shortName(p: ScoredProduct): string {
  return p.name.startsWith(`${p.brand} `) ? p.name.slice(p.brand.length + 1) : p.name;
}

function ProductSide({ product }: { product: ScoredProduct }) {
  const tier = getScoreTier(product.criticScore);
  const price = formatPrice(product.launchPrice);
  return (
    <Link href={`/product/${product.slug}/`} className="card flex flex-col p-3 hover:border-ink sm:p-4">
      <div className="overflow-hidden rounded-lg border border-line">
        <ProductImage product={product} className="aspect-4/3 w-full" />
      </div>
      <h2 className="mt-3 text-sm font-bold leading-snug text-ink sm:text-base">{product.name}</h2>
      <div className="mt-2 flex items-center gap-2.5">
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

function ScoreCell({ review, wins }: { review: ScoredProduct['reviews'][number]; wins: boolean }) {
  return (
    <td className="px-1 py-1.5 text-center">
      <a
        href={review.url}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex min-h-9 min-w-11 items-center justify-center rounded-md px-2 tabular-nums ${
          wins ? 'bg-score-great/15 font-bold text-score-great' : 'text-ink-muted hover:text-ink'
        }`}
      >
        {review.score}
      </a>
    </td>
  );
}

function SplitBar({ a, tie, b }: { a: number; tie: number; b: number }) {
  const total = a + tie + b;
  return (
    <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
      <div className="bg-ink" style={{ width: `${(a / total) * 100}%` }} />
      <div className="bg-ink-faint/40" style={{ width: `${(tie / total) * 100}%` }} />
      <div className="bg-brand" style={{ width: `${(b / total) * 100}%` }} />
    </div>
  );
}

function Said({ product }: { product: ScoredProduct }) {
  return (
    <div className="card p-5">
      <h2 className="text-base font-bold text-ink">{product.name}</h2>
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
