import { describe, expect, it } from 'vitest';
import { buildMatchups, getMatchups, matchupCopy, specRows, MIN_SPEC_ROWS } from '@/lib/compare';
import type { ScoredProduct } from '@/lib/data';
import { fitTitle } from '@/lib/seo';
import { MAX_TITLE_LENGTH } from '@/config/seo';
import comparisons from '../data/comparisons.json';
import { product } from './fixtures';

const OUTLETS = Array.from({ length: 12 }, (_, i) => `o${i}`);

let n = 0;
/** A scored product reviewed by the first `outlets` outlets. */
function p(over: {
  brand?: string;
  category?: ScoredProduct['category'];
  kind?: ScoredProduct['art']['kind'];
  releaseDate?: string;
  launchPrice?: number | null;
  outlets?: number;
}): ScoredProduct {
  n += 1;
  const base = product({ id: `p${n}`, slug: `p${n}`, brand: over.brand ?? `Brand${n}` });
  const reviews = OUTLETS.slice(0, over.outlets ?? 10).map((o) => ({
    outletId: o,
    outlet: { id: o, name: o, tier: 1, domain: `${o}.com` },
    score: 80,
  }));
  return {
    ...base,
    category: over.category ?? 'phone',
    art: { ...base.art, kind: over.kind ?? 'phone' },
    releaseDate: over.releaseDate ?? '2026-03-01',
    launchPrice: over.launchPrice === undefined ? 999 : over.launchPrice,
    reviews,
    reviewCount: reviews.length,
    criticScore: 80,
  } as unknown as ScoredProduct;
}

describe('buildMatchups', () => {
  it('pairs rivals of one category, form factor, generation and price band', () => {
    const a = p({});
    const b = p({ launchPrice: 1099 });
    expect(buildMatchups([a, b]).map((m) => m.kind)).toEqual(['rival']);
    expect(buildMatchups([a, p({ category: 'laptop' })])).toHaveLength(0);
    expect(buildMatchups([a, p({ kind: 'foldable' })])).toHaveLength(0);
    expect(buildMatchups([a, p({ launchPrice: 1500 })])).toHaveLength(0);
    expect(buildMatchups([a, p({ releaseDate: '2026-12-01' })])).toHaveLength(0);
  });

  it('needs enough reviews and enough outlets in common', () => {
    expect(buildMatchups([p({}), p({ outlets: 7 })])).toHaveLength(0);
    expect(buildMatchups([p({ outlets: 6 }), p({ outlets: 6 })])).toHaveLength(0);
  });

  it('keeps a brand lineup and its older-vs-newer pairs, old model first', () => {
    const old = p({ brand: 'Apple', releaseDate: '2025-09-19', launchPrice: 1099 });
    const fresh = p({ brand: 'Apple', releaseDate: '2026-09-18', launchPrice: 1199 });
    const sibling = p({ brand: 'Apple', releaseDate: '2026-09-18', launchPrice: 799 });
    const ms = buildMatchups([fresh, old, sibling]);
    const gen = ms.find((m) => m.a.id === old.id && m.b.id === fresh.id);
    expect(gen?.kind).toBe('generations');
    expect(ms.find((m) => [m.a.id, m.b.id].sort().join() === [fresh.id, sibling.id].sort().join())?.kind).toBe(
      'lineup',
    );
  });

  it('skips a same-brand pair 2x apart in price, and rival wearables', () => {
    expect(
      buildMatchups([p({ brand: 'Apple', launchPrice: 1200 }), p({ brand: 'Apple', launchPrice: 599 })]),
    ).toHaveLength(0);
    expect(
      buildMatchups([p({ category: 'wearable', kind: 'watch' }), p({ category: 'wearable', kind: 'watch' })]),
    ).toHaveLength(0);
  });

  it('keeps a published slug when prices drift apart', () => {
    const a = p({});
    const b = p({ launchPrice: 1999 });
    const slug = `${a.slug}-vs-${b.slug}`;
    expect(buildMatchups([a, b])).toHaveLength(0);
    expect(buildMatchups([a, b], [slug]).map((m) => m.slug)).toEqual([slug]);
  });
});

describe('specRows', () => {
  it('lines up specs under the same or an equivalent label, and leaves out one-sided ones', () => {
    const a = {
      specs: [
        { label: 'Battery life', value: '8h' },
        { label: 'EQ', value: '10-band' },
      ],
    };
    const b = { specs: [{ label: 'Battery (earbuds)', value: '6h' }] };
    expect(specRows({ a, b } as never)).toEqual([{ label: 'Battery life', a: '8h', b: '6h' }]);
  });
});

describe('published comparisons', () => {
  const all = getMatchups();

  it('have unique slugs and titles that fit at least in the short form', () => {
    expect(new Set(all.map((m) => m.slug)).size).toBe(all.length);
    for (const m of all) {
      const t = fitTitle([`${m.a.name} vs ${m.b.name}: critic scores compared`, `${m.a.name} vs ${m.b.name}`]);
      const text = typeof t === 'string' ? t : t.absolute;
      expect(text.length, m.slug).toBeLessThanOrEqual(Math.max(MAX_TITLE_LENGTH, `${m.a.name} vs ${m.b.name}`.length));
    }
  });

  it('only keep copy for pages the site publishes', () => {
    const slugs = new Set(all.map((m) => m.slug));
    for (const slug of Object.keys(comparisons)) expect(slugs.has(slug), slug).toBe(true);
    for (const m of all) if (matchupCopy(m.slug)) expect(matchupCopy(m.slug)!.differences.length).toBeGreaterThan(1);
  });

  it('show a spec table only with enough shared rows', () => {
    expect(MIN_SPEC_ROWS).toBeGreaterThanOrEqual(3);
  });
});
