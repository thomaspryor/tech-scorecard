import Link from 'next/link';
import type { ComputedProduct } from '@/lib/engine';
import { ProductImage } from './ProductImage';
import { ScoreBadge } from './ScoreBadge';

/**
 * Poster tile with corner score, like Broadway Scorecard's MiniShowCard.
 * `compact` makes it shorter on phones (the homepage row, so the product list starts higher).
 */
export function MiniProductCard({ product, compact = false }: { product: ComputedProduct; compact?: boolean }) {
  return (
    <Link href={`/product/${product.slug}/`} className="group block w-full">
      <div
        className={`relative ${compact ? 'aspect-square sm:aspect-3/4' : 'aspect-3/4'} overflow-hidden rounded-xl border border-line shadow-card transition-transform duration-200 group-hover:-translate-y-0.5`}
      >
        <ProductImage product={product} />
        <div className="absolute bottom-2 right-2">
          <ScoreBadge score={product.criticScore} size="sm" />
        </div>
      </div>
      {/* The name starts with the brand (validated), so no separate brand line. */}
      <p
        className={`mt-2 ${compact ? 'line-clamp-2 sm:line-clamp-3' : 'line-clamp-3'} break-words text-sm font-semibold leading-snug`}
      >
        {product.name}
      </p>
    </Link>
  );
}
