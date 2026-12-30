import { describe, expect, it } from 'vitest';
import { getRankedProducts, getScoredProducts } from '@/lib/data';
import { getRoundups } from '@/lib/roundups';
import { MIN_REVIEWS_FOR_SCORE, MIN_REVIEWS_FOR_TOP_LISTS } from '@/config/scoring';

describe('top lists', () => {
  it('ask for more reviews than a score does', () => {
    expect(MIN_REVIEWS_FOR_TOP_LISTS).toBeGreaterThan(MIN_REVIEWS_FOR_SCORE);
  });

  it('hold every scored product with enough reviews, best first, and no other', () => {
    const enough = getScoredProducts().filter((p) => p.reviews.length >= MIN_REVIEWS_FOR_TOP_LISTS);
    expect(getRankedProducts().map((p) => p.id)).toEqual(enough.map((p) => p.id));
  });

  it('apply the minimum to roundup pages too', () => {
    for (const r of getRoundups())
      for (const p of r.products)
        expect(p.reviewCount, `${r.slug}: ${p.id}`).toBeGreaterThanOrEqual(MIN_REVIEWS_FOR_TOP_LISTS);
  });
});
