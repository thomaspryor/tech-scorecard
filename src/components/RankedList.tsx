import { ProductListCard } from '@/components/product-cards';
import type { ScoredProduct } from '@/lib/data';

/** Numbered list of products, best first, used by the best, category and roundup pages. */
export function RankedList({ products }: { products: ScoredProduct[] }) {
  return (
    <ol className="mt-6 space-y-3">
      {products.map((p, i) => (
        <li key={p.id} className="flex items-center gap-3">
          <span className="w-6 shrink-0 text-center text-sm font-bold text-ink-faint">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <ProductListCard product={p} heading="h2" />
          </div>
        </li>
      ))}
    </ol>
  );
}
