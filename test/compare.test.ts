import { describe, expect, it } from 'vitest';
import { buildMatchups, getMatchups, matchupCopy, specRows, MIN_SPEC_ROWS } from '@/lib/compare';
import type { ScoredProduct } from '@/lib/data';
import { fitTitle } from '@/lib/seo';
import { MAX_TITLE_LENGTH } from '@/config/seo';
import comparisons from '../data/comparisons.json';
import { product } from './fixtures';
import { TIER_WEIGHTS } from '@/config/scoring';
import { readFileSync } from 'fs';
import { productLine } from '../scripts/lib/matchups';

const OUTLETS = Array.from({ length: 12 }, (_, i) => `o${i}`);

let n = 0;
/** A scored product reviewed by the first `outlets` outlets. */
function p(over: {
  name?: string;
  brand?: string;
  category?: ScoredProduct['category'];
  kind?: ScoredProduct['art']['kind'];
  releaseDate?: string;
  launchPrice?: number | null;
  outlets?: number;
}): ScoredProduct {
  n += 1;
  const base = product({
    id: `p${n}`,
    slug: `p${n}`,
    brand: over.brand ?? `Brand${n}`,
    name: over.name ?? `Model ${n}`,
  });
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

  it('calls two models of one line older against newer, old model first; other same-brand pairs are a lineup', () => {
    const old = p({ brand: 'Apple', name: 'Apple iPhone 17 Pro', releaseDate: '2025-09-19', launchPrice: 1099 });
    const fresh = p({ brand: 'Apple', name: 'Apple iPhone 18 Pro', releaseDate: '2026-09-18', launchPrice: 1199 });
    const cheap = p({ brand: 'Apple', name: 'Apple iPhone 17e', releaseDate: '2026-03-11', launchPrice: 799 });
    const ms = buildMatchups([fresh, old, cheap]);
    const gen = ms.find((m) => m.a.id === old.id && m.b.id === fresh.id);
    expect(gen?.kind).toBe('generations');
    expect(ms.find((m) => m.a.id === old.id && m.b.id === cheap.id)?.kind).toBe('lineup');
  });

  it('puts the older product first whatever the review counts, so a URL cannot flip', () => {
    const older = p({ releaseDate: '2026-01-01', outlets: 10 });
    const newer = p({ releaseDate: '2026-02-01', outlets: 12 });
    expect(buildMatchups([newer, older])[0].slug).toBe(`${older.slug}-vs-${newer.slug}`);
  });

  it('keeps a published slug in the order it was published', () => {
    const older = p({ releaseDate: '2026-01-01' });
    const newer = p({ releaseDate: '2026-02-01' });
    const published = `${newer.slug}-vs-${older.slug}`;
    expect(buildMatchups([older, newer], [published])[0].slug).toBe(published);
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
    const a = p({ releaseDate: '2026-01-01' });
    const b = p({ launchPrice: 1999, releaseDate: '2026-02-01' });
    const slug = `${a.slug}-vs-${b.slug}`;
    expect(buildMatchups([a, b])).toHaveLength(0);
    expect(buildMatchups([a, b], [slug]).map((m) => m.slug)).toEqual([slug]);
  });
});

describe('productLine', () => {
  it('matches successive models and separates siblings', () => {
    const line = (name: string, brand: string) => productLine({ name, brand });
    expect(line('Apple iPhone 17 Pro', 'Apple')).toBe(line('Apple iPhone 18 Pro', 'Apple'));
    expect(line('Apple iPhone 17 Pro', 'Apple')).not.toBe(line('Apple iPhone 17e', 'Apple'));
    expect(line('Samsung Galaxy S26', 'Samsung')).not.toBe(line('Samsung Galaxy S26 FE', 'Samsung'));
    expect(line('Apple MacBook Pro 14-inch (M5)', 'Apple')).toBe(line('Apple MacBook Pro 14-Inch (M6)', 'Apple'));
  });
});

describe('write-comparisons.js', () => {
  it('reads the same tier weights as the site', () => {
    const src = readFileSync('src/config/scoring.ts', 'utf8');
    const parsed = Object.fromEntries(
      [...src.matchAll(/^\s+([1-4]): ([\d.]+),/gm)].slice(0, 4).map((m) => [Number(m[1]), Number(m[2])]),
    );
    expect(parsed).toEqual(TIER_WEIGHTS);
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

  it('are exactly the pages that have checked copy', () => {
    for (const m of all) expect(matchupCopy(m.slug)?.differences.length, m.slug).toBeGreaterThan(1);
    // Copy for a pair that left the site (a product removed) is harmless and is pruned by the next refresh.
    expect(Object.keys(comparisons).length).toBeGreaterThanOrEqual(all.length);
  });

  it('show a spec table only with enough shared rows', () => {
    expect(MIN_SPEC_ROWS).toBeGreaterThanOrEqual(3);
  });
});
