import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getAllProducts, getProduct, indexableCategories, isPhotoRetouched } from '@/lib/data';
import { getScoreTier, type ScoreTier } from '@/config/score-buckets';
import type { ComputedProduct } from '@/lib/engine';
import { TIER_WEIGHTS, EARLY_SCORE_BELOW } from '@/config/scoring';
import { formatDate, formatPrice, releaseLabel, CATEGORY_PLURAL } from '@/lib/format';
import {
  ProductImage,
  MiniProductCard,
  OutletTierChip,
  ProductChips,
  ScoreBadge,
  ScoreBreakdownBar,
} from '@/components/product-cards';
import { ReviewList } from '@/components/ReviewRow';
import { JsonLd } from '@/components/JsonLd';
import { consensusSentences } from '@/lib/consensus';
import { roundupsFor } from '@/lib/roundups';
import { getMatchups } from '@/lib/compare';
import { MatchupLinks } from '@/components/MatchupLinks';
import { abs, breadcrumbLd, clip, fitTitle, socialMeta, titleCandidates } from '@/lib/seo';

type Params = { slug: string };

export function generateStaticParams(): Params[] {
  return getAllProducts().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const p = getProduct((await params).slug);
  if (!p) return {};
  const score = p.criticScore != null ? Math.round(p.criticScore) : null;
  const titles = titleCandidates.product(p.name, score);
  const lead = score != null ? `${p.name} review score: ${score}/100 from ${p.reviewCount} professional reviews. ` : '';
  const description = clip(`${lead}${p.criticsTake}`, 158);
  const url = `/product/${p.slug}/`;
  return {
    title: fitTitle(titles),
    description,
    alternates: { canonical: url },
    // Share cards have no length limit, so they keep the full title. The image URL keeps its trailing
    // slash: without it Vercel answers with a redirect, which some link-preview scrapers do not follow.
    ...socialMeta(titles[0], description, url, `${url}opengraph-image/`),
  };
}

export default async function ProductPage({ params }: { params: Promise<Params> }) {
  const product = getProduct((await params).slug);
  if (!product) notFound();
  const tier = product.criticScore != null ? getScoreTier(product.criticScore) : null;
  const price = formatPrice(product.launchPrice);
  // Same category first, then by score; four is enough to compare.
  const others = getAllProducts()
    .filter((p) => p.id !== product.id)
    .sort((a, b) => Number(b.category === product.category) - Number(a.category === product.category))
    .slice(0, 4);

  const consensus = consensusSentences(product);
  const lists = roundupsFor(product);
  const matchups = getMatchups()
    .filter((m) => m.a.id === product.id || m.b.id === product.id)
    .slice(0, 6);
  const categoryHasPage = indexableCategories().includes(product.category);
  const crumbs = [
    { name: 'Home', path: '/' },
    ...(categoryHasPage ? [{ name: CATEGORY_PLURAL[product.category], path: `/category/${product.category}/` }] : []),
    { name: product.name, path: `/product/${product.slug}/` },
  ];
  // No Review or AggregateRating markup: Google says not to mark up ratings aggregated from other sites.
  const pageLd = [
    breadcrumbLd(crumbs),
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: `${product.name} reviews`,
      url: abs(`/product/${product.slug}/`),
      about: { '@type': 'Thing', name: product.name },
      ...(product.latestReviewDate ? { dateModified: product.latestReviewDate } : {}),
      ...(product.image ? { primaryImageOfPage: abs(product.image.src) } : {}),
    },
  ];

  return (
    <div className="mx-auto max-w-3xl px-4 pb-4 pt-6 sm:px-6">
      <JsonLd data={pageLd} />
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-ink-faint">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        <span className="mx-2">/</span>
        {categoryHasPage ? (
          <Link href={`/category/${product.category}/`} className="hover:text-ink">
            {CATEGORY_PLURAL[product.category]}
          </Link>
        ) : (
          <span>{CATEGORY_PLURAL[product.category]}</span>
        )}
        <span className="mx-2">/</span>
        <span className="text-ink">{product.name}</span>
      </nav>

      {/* Hero card */}
      <section className="card p-4 sm:p-5">
        <div className="flex gap-4 sm:gap-6">
          <div className="w-28 shrink-0 sm:w-44">
            <div className="overflow-hidden rounded-xl border border-line">
              <ProductImage product={product} variant="hero" priority className="aspect-3/4 w-full" />
            </div>
            {product.image && (
              <p className="mt-1 text-center text-[11px] text-ink-faint">
                Image: {product.image.credit}
                {isPhotoRetouched(product.slug) ? ', retouched' : ''}
              </p>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <ProductChips category={product.category} />
            <h1 className="mt-2 text-2xl font-extrabold leading-tight wrap-break-word hyphens-auto sm:text-4xl sm:leading-10">
              {product.name}
            </h1>
            <p className="mt-1.5 text-sm text-ink-muted sm:text-base">
              {product.brand}
              {price && <> · From {price}</>}
            </p>
            <p className="text-xs text-ink-faint sm:text-sm">{releaseLabel(product.releaseDate)}</p>
            <div className="mt-4 hidden items-center gap-4 sm:flex">
              <ScoreBadge score={product.criticScore} size="lg" />
              <ScoreSummary product={product} tier={tier} />
            </div>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-4 sm:hidden">
          <ScoreBadge score={product.criticScore} size="lg" />
          <ScoreSummary product={product} tier={tier} />
        </div>

        <div className="mt-5">
          <ScoreBreakdownBar breakdown={product.breakdown} />
        </div>

        <div className="mt-5">
          <h2 className="section-label">Critics&apos; Take</h2>
          <p className="mt-2 leading-relaxed text-ink">{product.criticsTake}</p>
        </div>

        {product.officialUrl && (
          <div className="mt-5 flex flex-wrap gap-2">
            <a
              href={product.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-[#1a1a1a] hover:bg-brand-hover"
            >
              From the manufacturer <span aria-hidden="true">→</span>
            </a>
          </div>
        )}
      </section>

      {/* Loved / gripes */}
      <section className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="card p-5">
          <h2 className="section-label text-score-great">What critics loved</h2>
          <ul className="mt-3 space-y-2 text-sm leading-relaxed">
            {product.loved.map((x) => (
              <li key={x} className="flex gap-2">
                <span className="text-score-great" aria-hidden="true">
                  +
                </span>
                <span>{x}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card p-5">
          <h2 className="section-label text-score-skip">Common gripes</h2>
          <ul className="mt-3 space-y-2 text-sm leading-relaxed">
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
      </section>

      {consensus.length > 0 && (
        <section className="card mt-6 p-5" aria-labelledby="consensus">
          <h2 id="consensus" className="section-label">
            Where critics agree and disagree
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-ink">{consensus.join(' ')}</p>
        </section>
      )}

      {/* Critic Scorecard */}
      <section className="card mt-6 p-4 sm:p-6" aria-labelledby="scorecard">
        <div className="flex items-baseline justify-between">
          <h2 id="scorecard" className="section-label">
            Critic Scorecard
          </h2>
          <span className="text-xs text-ink-faint">{product.reviewCount} reviews</span>
        </div>
        <div className="sort-toggle js-sort relative mt-3">
          <input
            type="radio"
            name={`sort-${product.slug}`}
            id={`sort-score-${product.slug}`}
            className="by-score"
            defaultChecked
          />
          <input type="radio" name={`sort-${product.slug}`} id={`sort-date-${product.slug}`} className="by-date" />
          <div className="sort-labels flex items-center gap-3 text-sm">
            <span className="text-ink-faint">Sort:</span>
            <label htmlFor={`sort-score-${product.slug}`} className="lbl-score">
              By Score
            </label>
            <label htmlFor={`sort-date-${product.slug}`} className="lbl-date">
              By Date
            </label>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-faint">
            <span>Weighted by outlet tier:</span>
            {([1, 2, 3, 4] as const).map((t) => (
              <span key={t} className="inline-flex items-center gap-1">
                <OutletTierChip tier={t} />
                {Math.round(TIER_WEIGHTS[t] * 100)}%
              </span>
            ))}
          </div>
          <div className="mt-1">
            <ReviewList
              reviews={product.reviews}
              id={`reviews-${product.slug}`}
              dateRadioId={`sort-date-${product.slug}`}
            />
          </div>
        </div>
        <div className="mt-3 border-t border-line pt-3 text-xs">
          <Link href="/methodology/" className="text-ink-faint hover:text-ink">
            How this score works →
          </Link>
        </div>
      </section>

      {/* Quick facts */}
      <section className="card mt-6 p-4 sm:p-6" aria-labelledby="facts">
        <h2 id="facts" className="section-label">
          Quick Facts
        </h2>
        <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          {product.specs.map((s) => (
            <div key={s.label} className="min-w-0">
              <dt className="text-xs text-ink-faint">{s.label}</dt>
              <dd className="text-sm font-medium text-ink">{s.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {matchups.length > 0 && (
        <section className="mt-10" aria-labelledby="head-to-head">
          <h2 id="head-to-head" className="mb-3 text-lg font-bold">
            Head to head
          </h2>
          <MatchupLinks items={matchups} />
        </section>
      )}

      <section className="mt-10" aria-labelledby="more">
        <h2 id="more" className="mb-3 text-lg font-bold">
          Compare with
        </h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {others.map((p) => (
            <MiniProductCard key={p.id} product={p} />
          ))}
        </div>
        {(lists.length > 0 || categoryHasPage) && (
          <ul className="mt-4 flex flex-wrap gap-2 text-sm">
            {categoryHasPage && (
              <li>
                <Link
                  href={`/category/${product.category}/`}
                  className="inline-flex min-h-11 items-center rounded-full border border-line px-4 hover:border-ink"
                >
                  All {CATEGORY_PLURAL[product.category].toLowerCase()}
                </Link>
              </li>
            )}
            {lists.map((r) => (
              <li key={r.slug}>
                <Link
                  href={`/best/${r.slug}/`}
                  className="inline-flex min-h-11 items-center rounded-full border border-line px-4 hover:border-ink"
                >
                  Best {r.subject}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ScoreSummary({ product, tier }: { product: ComputedProduct; tier: ScoreTier | null }) {
  return (
    <div className="min-w-0">
      <p className={`text-xl font-bold sm:text-2xl ${tier?.textClass ?? 'text-ink-faint'}`}>
        {tier?.label ?? 'Not Yet Rated'}
      </p>
      <p className="text-sm text-ink-muted">Based on {product.reviewCount} Critic Reviews</p>
      <p className="text-xs text-ink-faint">
        {product.ratedCount} with a published score, {product.reviewCount - product.ratedCount} scored from text ·{' '}
        <Link href="/methodology/" className="underline underline-offset-2 hover:text-ink">
          How it works
        </Link>
      </p>
      {product.latestReviewDate && (
        <p className="text-xs text-ink-faint">Latest review {formatDate(product.latestReviewDate)}</p>
      )}
      {product.criticScore != null && product.reviewCount < EARLY_SCORE_BELOW && (
        <p className="mt-1 text-xs font-semibold text-score-tepid">
          Early score: only {product.reviewCount} reviews so far
        </p>
      )}
    </div>
  );
}
