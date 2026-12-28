import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  datedBeforeLaunchCount,
  findByOutletSearch,
  hiddenOpenedCount,
  isGoogleWrapper,
  isListingUrl,
  pickBrandPage,
  pickResults,
  searchName,
  serpDate,
} from '../scripts/lib/discovery';
import { readUsage } from '../scripts/lib/fetch-ladder';

const outlets = [
  { id: 'the-verge', name: 'The Verge', tier: 1, domain: 'theverge.com' },
  { id: 'cnet', name: 'CNET', tier: 1, domain: 'cnet.com' },
  { id: 'gsmarena', name: 'GSMArena', tier: 3, domain: 'gsmarena.com' },
];
const pixel10 = { id: 'pixel-10', name: 'Google Pixel 10', brand: 'Google' };
let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'serp-'));
  process.env.FETCH_LADDER_DIR = join(dir, 'ladder');
  process.env.SCRAPINGDOG_API_KEY = 'test-key';
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SCRAPINGDOG_API_KEY;
  delete process.env.FETCH_LADDER_DIR;
  rmSync(dir, { recursive: true, force: true });
});

/** A search that answers each site: query with the given results. */
function google(bySite: Record<string, { link: string; title: string; date?: string }[]>) {
  const queries: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const q = new URL(url).searchParams.get('query') || '';
      queries.push(q);
      const site = q.match(/^site:(\S+)/)?.[1] || '';
      return new Response(JSON.stringify({ organic_results: bySite[site] || [] }), { status: 200 });
    }),
  );
  return queries;
}

describe('searchName', () => {
  it('opens brackets, drops years and sizes, and spells out +', () => {
    expect(searchName('Apple MacBook Air (M5, 2026)')).toBe('Apple MacBook Air M5');
    expect(searchName('Samsung Galaxy S26+')).toBe('Samsung Galaxy S26 Plus');
    expect(searchName('Valve Steam Frame (256GB)')).toBe('Valve Steam Frame');
  });
});

describe('serpDate', () => {
  it('reads the calendar dates Google gives and ignores anything else', () => {
    expect(serpDate('Feb 18, 2026')).toBe('2026-02-18');
    expect(serpDate('Sept 3, 2025')).toBe('2025-09-03');
    expect(serpDate('18 Feb 2026')).toBe('2026-02-18');
    expect(serpDate('3 days ago')).toBe('');
    expect(serpDate('')).toBe('');
    expect(serpDate(undefined)).toBe('');
    expect(serpDate('Foo 18, 2026')).toBe('');
  });
});

describe('isListingUrl', () => {
  it('flags home, tag, author and search pages', () => {
    expect(isListingUrl('https://www.theverge.com/')).toBe(true);
    expect(isListingUrl('https://www.theverge.com/tag/pixel/')).toBe(true);
    expect(isListingUrl('https://www.cnet.com/author/jane/')).toBe(true);
    expect(isListingUrl('https://www.theverge.com/reviews/123/pixel-10-review')).toBe(false);
  });
});

describe('pickResults', () => {
  it('drops siblings, listings and other sites, and ranks the named review first', () => {
    const results = [
      {
        link: 'https://www.theverge.com/tech/1/pixel-10a-hands-on',
        title: 'The Pixel 10A is a little too much like last year',
      },
      { link: 'https://www.theverge.com/tag/google-pixel', title: 'Google Pixel' },
      { link: 'https://www.cnet.com/reviews/pixel-10', title: 'Pixel 10 review' },
      { link: 'https://www.theverge.com/news/2/google-event', title: 'Everything Google announced' },
      { link: 'https://www.theverge.com/reviews/3/google-pixel-10-review', title: 'Google Pixel 10 review: steady' },
    ];
    expect(pickResults(results, pixel10, outlets[0], outlets)).toEqual([
      'https://www.theverge.com/reviews/3/google-pixel-10-review',
      'https://www.theverge.com/news/2/google-event',
    ]);
  });

  it('drops a result about another product on the site', () => {
    const pro = { id: 'pixel-10-pro-fold', name: 'Google Pixel 10 Pro Fold', brand: 'Google' };
    const s26 = { id: 'galaxy-s26', name: 'Samsung Galaxy S26', brand: 'Samsung' };
    const ultra = { id: 'galaxy-s26-ultra', name: 'Samsung Galaxy S26 Ultra', brand: 'Samsung' };
    const results = [
      { link: 'https://www.theverge.com/reviews/galaxy-s26-review', title: 'Samsung Galaxy S26 review' },
      { link: 'https://www.theverge.com/reviews/galaxy-s26-ultra-review', title: 'Samsung Galaxy S26 Ultra review' },
    ];
    expect(pickResults(results, ultra, outlets[0], outlets, [s26, ultra, pro])).toEqual([
      'https://www.theverge.com/reviews/galaxy-s26-ultra-review',
    ]);
  });

  it('drops a result about the smaller sibling even when the site does not carry it', () => {
    const ultra = { id: 'galaxy-s26-ultra', name: 'Samsung Galaxy S26 Ultra', brand: 'Samsung' };
    const results = [
      { link: 'https://www.theverge.com/reviews/galaxy-s26-review', title: 'Samsung Galaxy S26 review' },
      { link: 'https://www.theverge.com/reviews/galaxy-s26-ultra-review', title: 'Samsung Galaxy S26 Ultra review' },
    ];
    expect(pickResults(results, ultra, outlets[0], outlets, [ultra])).toEqual([
      'https://www.theverge.com/reviews/galaxy-s26-ultra-review',
    ]);
  });

  it('keeps only results naming the product when asked (a loose search)', () => {
    const results = [
      { link: 'https://www.theverge.com/reviews/1/old-tablet-review', title: 'Some old tablet review' },
      { link: 'https://www.theverge.com/reviews/3/google-pixel-10-review', title: 'Google Pixel 10 review' },
    ];
    expect(pickResults(results, pixel10, outlets[0], outlets, [], { requireNamed: true })).toEqual([
      'https://www.theverge.com/reviews/3/google-pixel-10-review',
    ]);
  });

  it('drops a result Google dates more than 21 days before launch, and keeps undated and later ones', () => {
    const p = { ...pixel10, releaseDate: '2026-08-28' };
    const results = [
      {
        link: 'https://www.theverge.com/reviews/1/google-pixel-9-review',
        title: 'Google Pixel 10 review',
        date: '2025-08-20',
      },
      {
        link: 'https://www.theverge.com/news/2/pixel-10-announced',
        title: 'Google Pixel 10 announced',
        date: '2026-08-06',
      },
      {
        link: 'https://www.theverge.com/reviews/3/google-pixel-10-review',
        title: 'Google Pixel 10 review',
        date: '2026-08-07',
      },
      {
        link: 'https://www.theverge.com/reviews/4/pixel-10-long-term',
        title: 'Google Pixel 10 review, later',
        date: '',
      },
    ];
    const before = datedBeforeLaunchCount();
    expect(pickResults(results, p, outlets[0], outlets)).toEqual([
      'https://www.theverge.com/reviews/3/google-pixel-10-review',
      'https://www.theverge.com/reviews/4/pixel-10-long-term',
    ]);
    expect(datedBeforeLaunchCount() - before).toBe(2);
    // Without a release date nothing is dropped on its date.
    expect(pickResults(results.slice(0, 2), pixel10, outlets[0], outlets)).toHaveLength(2);
    expect(pickResults(results.slice(0, 1), { ...p, releaseDate: '2026-13-01' }, outlets[0], outlets)).toHaveLength(1);
    expect(pickResults(results.slice(0, 1), pixel10, outlets[0], outlets)).toEqual([results[0].link]);
  });

  it('recognises Google redirect links', () => {
    expect(isGoogleWrapper('https://www.google.com/url?opi=1&sa=U&url=CAES')).toBe(true);
    expect(isGoogleWrapper('https://www.theverge.com/url-shorteners-review')).toBe(false);
  });
});

describe('findByOutletSearch', () => {
  const opts = { skip: new Set<string>(), maxTier: 4, maxQueries: 10, runLimit: 100 };

  it('searches each outlet once, in rank order, and returns the picked pages', async () => {
    const queries = google({
      'theverge.com': [
        { link: 'https://www.theverge.com/reviews/3/google-pixel-10-review', title: 'Google Pixel 10 review' },
      ],
      'gsmarena.com': [
        { link: 'https://www.gsmarena.com/google_pixel_10-review-2900.php', title: 'Google Pixel 10 review' },
      ],
    });
    const res = await findByOutletSearch(pixel10, outlets, {
      ...opts,
      rank: (o) => (o.id === 'gsmarena' ? 0 : o.tier),
    });
    expect(queries[0]).toBe('site:gsmarena.com "Google Pixel 10" intitle:review');
    expect(res.searchedIds).toEqual(['gsmarena', 'the-verge', 'cnet']);
    expect(res.urls).toEqual([
      'https://www.gsmarena.com/google_pixel_10-review-2900.php',
      'https://www.theverge.com/reviews/3/google-pixel-10-review',
    ]);
    // CNET answered with nothing of its own: asked once more, then once without the exact phrase.
    expect(queries.slice(2)).toEqual([
      'site:cnet.com "Google Pixel 10" intitle:review',
      'site:cnet.com "Google Pixel 10" intitle:review',
      'site:cnet.com Google Pixel 10 review',
    ]);
    expect(readUsage().serp).toBe(5);
  });

  it('skips outlets that already have a review and those above maxTier, and stops at the run limit', async () => {
    const queries = google({});
    await findByOutletSearch(pixel10, outlets, { ...opts, skip: new Set(['the-verge']), maxTier: 2 });
    expect(queries.every((q) => q.startsWith('site:cnet.com'))).toBe(true);
    expect(readUsage().serp).toBe(3);
    const more = google({});
    await findByOutletSearch({ ...pixel10, id: 'x', name: 'Google Pixel 11' }, outlets, { ...opts, runLimit: 4 });
    expect(more).toHaveLength(1); // three searches were already used in this run, so only one more fits under 4
  });

  it('reports a spent run budget as such, not as one failed search per remaining outlet', async () => {
    const queries = google({});
    const res = await findByOutletSearch(pixel10, outlets, { ...opts, runLimit: 0 });
    expect(queries).toHaveLength(0);
    expect(res.failed).toBe(0);
    expect(res.capped).toBe(true);
  });

  it('answers a repeated question from the cache, for free', async () => {
    const queries = google({
      'theverge.com': [
        { link: 'https://www.theverge.com/reviews/3/google-pixel-10-review', title: 'Google Pixel 10 review' },
      ],
    });
    await findByOutletSearch(pixel10, [outlets[0]], { ...opts, maxQueries: 1 });
    await findByOutletSearch(pixel10, [outlets[0]], { ...opts, maxQueries: 1 });
    expect(queries).toHaveLength(1);
    expect(readUsage().serp).toBe(1);
  });

  it('counts searches, not outlets, against the per-product limit, and leaves a cut-short outlet unsearched', async () => {
    const queries = google({}); // nothing from any outlet: each one would take 3 searches
    const res = await findByOutletSearch(pixel10, outlets, { ...opts, maxQueries: 4 });
    expect(queries).toHaveLength(4);
    // The first outlet took all 3 of its searches; the second got 1 of 3 before the limit, so a later pass may try it again.
    expect(res.searchedIds).toEqual(['the-verge']);
  });

  it('stops searching once the run has spent its search time, without touching the time paid page reads need', async () => {
    google({});
    process.env.SERP_TIME_CAP_S = '0';
    try {
      const res = await findByOutletSearch(pixel10, outlets, opts);
      expect(res.searchedIds).toEqual([]);
      expect(readUsage().serp).toBe(0);
    } finally {
      delete process.env.SERP_TIME_CAP_S;
    }
  });

  it('keeps the date Google gives, so an old page found by the search is never fetched', async () => {
    google({
      'theverge.com': [
        {
          link: 'https://www.theverge.com/reviews/1/google-pixel-10-review',
          title: 'Google Pixel 10 review',
          date: 'Aug 1, 2025',
        },
        {
          link: 'https://www.theverge.com/reviews/3/google-pixel-10-full-review',
          title: 'Google Pixel 10 review',
          date: 'Aug 20, 2026',
        },
      ],
    });
    const res = await findByOutletSearch({ ...pixel10, releaseDate: '2026-08-28' }, [outlets[0]], opts);
    expect(res.urls).toEqual(['https://www.theverge.com/reviews/3/google-pixel-10-full-review']);
  });

  /** A search whose results are all hidden behind Google redirect links; `opens` maps each link to the address it leads to. */
  function hiddenGoogle(
    rows: { link: string; title: string; displayed_link: string; date?: string }[],
    opens: Record<string, (string | null)[]>,
  ) {
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(url);
        if (u.pathname !== '/google_goto')
          return Response.json({ organic_results: rows.map((r) => ({ ...r, retry_after_seconds: 0 })) });
        const link = u.searchParams.get('url') || '';
        asked.push(link);
        const target = opens[link]?.shift();
        return Response.json(target ? { url: target } : { success: false, message: 'send this link again' });
      }),
    );
    return asked;
  }
  const wrap = (id: string) => `https://www.google.com/url?opi=1&url=${id}`;

  it('opens a hidden result that names the product, asking again when told to, and spends no further search', async () => {
    const review = 'https://www.theverge.com/reviews/3/google-pixel-10-review';
    const asked = hiddenGoogle(
      [
        { link: wrap('A'), title: 'Old phone review', displayed_link: 'https://www.theverge.com › Phones' },
        { link: wrap('B'), title: 'Google Pixel 10 review', displayed_link: 'https://www.youtube.com › watch' },
        { link: wrap('C'), title: 'Google Pixel 10 review', displayed_link: 'https://www.theverge.com › Phones' },
      ],
      { [wrap('C')]: [null, review] },
    );
    const before = hiddenOpenedCount();
    const res = await findByOutletSearch(pixel10, [outlets[0]], opts);
    expect(readUsage().serp).toBe(1);
    expect(res.urls).toEqual([review]);
    expect(asked).toEqual([wrap('C'), wrap('C')]);
    expect(hiddenOpenedCount() - before).toBe(1);
  });

  it('opens reviews before other pages, skips ones dated before launch, and keeps an answer it may not repeat', async () => {
    const at = { displayed_link: 'https://www.theverge.com › Phones' };
    const review = 'https://www.theverge.com/reviews/3/google-pixel-10-review';
    const asked = hiddenGoogle(
      [
        { link: wrap('old'), title: 'Google Pixel 10 review', date: 'Aug 1, 2025', ...at },
        { link: wrap('deal'), title: 'Google Pixel 10 deals', ...at },
        { link: wrap('news'), title: 'Google Pixel 10 launch news', ...at },
        { link: wrap('review'), title: 'Google Pixel 10 review', ...at },
      ],
      { [wrap('review')]: [review] },
    );
    const res = await findByOutletSearch({ ...pixel10, releaseDate: '2026-08-28' }, [outlets[0]], {
      ...opts,
      maxQueries: 1,
    });
    expect(res.urls).toEqual([review]);
    expect(res.failed).toBe(0);
    expect(asked).not.toContain(wrap('old'));
    expect(asked).not.toContain(wrap('news'));
  });

  it('stops asking for hidden addresses when they keep failing, and the searches go on', async () => {
    vi.resetModules(); // the count of failures lasts for the process
    const fresh = await import('../scripts/lib/discovery');
    const row = { title: 'Google Pixel 10 review', displayed_link: 'https://www.theverge.com › Phones' };
    const asked = hiddenGoogle([{ link: wrap('X'), ...row }], {}); // every request answers "send this link again"
    for (let i = 0; i < 8; i++) {
      const res = await fresh.findByOutletSearch(pixel10, [outlets[0]], opts);
      expect(res).toMatchObject({ urls: [], failed: 0, searchedIds: ['the-verge'] });
      rmSync(join(dir, 'ladder'), { recursive: true, force: true });
    }
    expect(asked).toHaveLength(12); // 6 failures of 2 requests each, then none
  });

  it('holds an opened address to the same rules: other sites, listings and early dates are dropped', async () => {
    const row = { title: 'Google Pixel 10 review', displayed_link: 'https://www.theverge.com › Phones' };
    const dated = { ...pixel10, releaseDate: '2026-08-28' };
    for (const [target, date] of [
      ['https://www.cnet.com/reviews/google-pixel-10-review', ''],
      ['https://www.theverge.com/tag/google-pixel-10', ''],
      ['https://www.theverge.com/reviews/1/google-pixel-10-review', 'Aug 1, 2025'],
      ['https://www.google.com/url?opi=1&url=again', ''],
    ]) {
      hiddenGoogle([{ link: wrap(target), date, ...row }], { [wrap(target)]: Array(9).fill(target) });
      const res = await findByOutletSearch(dated, [outlets[0]], opts);
      expect(res.urls, target).toEqual([]);
      rmSync(join(dir, 'ladder'), { recursive: true, force: true });
    }
  });

  it('does not search an outlet no service can read', async () => {
    const queries = google({});
    await findByOutletSearch(
      pixel10,
      [...outlets, { id: 'trusted-reviews', name: 'Trusted Reviews', tier: 2, domain: 'trustedreviews.com' }],
      {
        ...opts,
        skip: new Set(['the-verge', 'cnet', 'gsmarena']),
      },
    );
    expect(queries).toEqual([]);
  });

  it('stops after repeated failures, so the caller falls back to Gemini', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 500 })),
    );
    const res = await findByOutletSearch(pixel10, outlets, opts);
    expect(res.urls).toEqual([]);
    expect(res.failed).toBe(3);
  });
});

describe('pickBrandPage', () => {
  const samsung = (u: string) => u.includes('samsung.com');
  const s95h = { name: 'S95H OLED', brand: 'Samsung' };
  it('takes the US product page and drops the tracking tag', () => {
    const page = 'https://www.samsung.com/us/tvs/oled-tv/65-inch-oled-4k-tv-s95h-sku-qn65s95hafxza/';
    const title = '65 Inch S95H 4K TV';
    const results = [
      { link: 'https://www.youtube.com/watch?v=1', title: 'Samsung S95H OLED' },
      { link: 'https://www.samsung.com/uk/tvs/oled-tv/s95h/', title },
      { link: 'https://www.samsung.com/ca_en/tvs/s95h/', title },
      { link: 'https://ca-fr.samsung.com/tvs/s95h/', title },
      { link: 'https://www.samsung.com/us/support/model/s95h/', title },
      { link: `${page}?srsltid=abc`, title },
    ];
    expect(pickBrandPage(results, s95h, samsung)).toBe(page);
  });
  it("never takes Google's own redirect link as a Google product's page", () => {
    const link = 'https://www.google.com/url?opi=1&url=CAES';
    const pixel = { name: 'Pixel 10', brand: 'Google' };
    expect(pickBrandPage([{ link, title: 'Pixel 10' }], pixel, (u) => u.includes('google.com'))).toBeNull();
  });
  it('refuses a page about another model', () => {
    const sony = (u: string) => u.includes('sony.com');
    const link = 'https://electronics.sony.com/imaging/cameras/p/x';
    const r6 = { name: 'a7R VI', brand: 'Sony' };
    expect(pickBrandPage([{ link, title: 'Sony a7R V Camera' }], r6, sony)).toBeNull();
    expect(pickBrandPage([{ link, title: 'Sony a7R VI Camera' }], r6, sony)).toBe(link);
    const phone = { name: 'Pixel 10', brand: 'Google' };
    expect(
      pickBrandPage([{ link: 'https://store.google.com/product/p', title: 'Pixel 10 Pro' }], phone, () => true),
    ).toBeNull();
    const only = (title: string, l: string, p: { name: string; brand: string; releaseDate?: string }) =>
      pickBrandPage([{ link: l, title }], p, () => true);
    const www = 'https://www.brand.com/us/p/x';
    expect(only('BRAVIA 8 II OLED 4K TV', www, { name: 'Bravia 8', brand: 'Sony' })).toBeNull();
    expect(only('Galaxy Watch 8 Classic', www, { name: 'Galaxy Watch 8', brand: 'Samsung' })).toBeNull();
    expect(only('iPhone 17 Silicone Case', www, { name: 'iPhone 17', brand: 'Apple' })).toBeNull();
    const xps = { name: 'XPS 14', brand: 'Dell', releaseDate: '2026-01-20' };
    expect(only('XPS 14 Laptop (2025)', www, xps)).toBeNull();
    expect(only('XPS 14 Laptop (2026)', www, xps)).toBe(www);
    expect(only('fenix 8', 'https://forums.garmin.com/f/fenix-8', { name: 'Fenix 8', brand: 'Garmin' })).toBeNull();
    expect(only('S95H', 'https://www.samsung.com/levant/tvs/s95h/', s95h)).toBeNull();
    const lg = 'https://lg.com/us/tvs/g6';
    expect(only('65 Inch LG OLED evo G6', lg, { name: 'G6 OLED', brand: 'LG' })).toBe(lg);
  });
});
