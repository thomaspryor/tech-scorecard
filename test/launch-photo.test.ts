import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { brandOwned, findLaunchPhoto, photoCandidates, siteOf, upsized } from '../scripts/lib/launch-photo';

const page = `<html><head>
<meta property="og:image" content="/img/hero.jpg?v=1&amp;w=1200">
<meta name="twitter:image" content="https://cdn.example.com/brand-logo.png">
<script type="application/ld+json">{"@type":"Product","name":"X","image":["//cdn.example.com/x-front.png",{"url":"https://cdn.example.com/x-side.png"}]}</script>
</head></html>`;

describe('photoCandidates', () => {
  it('collects share and product images, resolved, without logos', () => {
    expect(photoCandidates(page, 'https://www.example.com/products/x/')).toEqual([
      'https://www.example.com/img/hero.jpg?v=1&w=1200',
      'https://cdn.example.com/x-front.png',
      'https://cdn.example.com/x-side.png',
    ]);
  });

  it('keeps photos whose file name only contains a filtered word', () => {
    const html = `<meta property="og:image" content="https://a.example.com/s27-flagship-hero.jpg"><meta property="og:image" content="https://a.example.com/brand_logo.png">`;
    expect(photoCandidates(html, 'https://a.example.com/')).toEqual(['https://a.example.com/s27-flagship-hero.jpg']);
  });

  it('adds large page images after the share images, skipping small ones and icons', () => {
    const html = `<meta property="og:image" content="https://a.example.com/share.jpg">
<nav><img src="/media/other-model.jpg"></nav>
<img src="/media/hero-front.jpg" width="1600"><img src="/media/tiny.png" width="64"><img data-src="https://img.example.com/side.webp?w=2000">
<img src="https://shop.retailer.com/x.jpg"><img src="/media/brand-logo.png"><img src="/media/diagram.svg">`;
    expect(photoCandidates(html, 'https://a.example.com/p/')).toEqual([
      'https://a.example.com/share.jpg',
      'https://a.example.com/media/hero-front.jpg',
      'https://img.example.com/side.webp?w=2000',
    ]);
  });

  it('upgrades http and skips broken JSON-LD', () => {
    const html = `<meta content="http://a.example.com/p.jpg" property="og:image"><script type="application/ld+json">{bad</script>`;
    expect(photoCandidates(html, 'https://a.example.com/')).toEqual(['https://a.example.com/p.jpg']);
  });
});

describe('findLaunchPhoto', () => {
  const c = { name: 'Example X', brand: 'Example', officialUrl: 'https://www.example.com/products/x/' };
  const image = (w: number, h: number) =>
    sharp({ create: { width: w, height: h, channels: 3, background: '#ddd' } })
      .png()
      .toBuffer();

  it('returns the first photo the judge accepts', async () => {
    const seen: string[] = [];
    const got = await findLaunchPhoto(c, {
      fetchPage: () => page,
      download: async (u) => {
        seen.push(u);
        return image(1200, 900);
      },
      judge: async () => (seen.length === 1 ? '{"ok": false, "reason": "banner"}' : '{"ok": true}'),
      parse: JSON.parse,
    });
    expect(got?.url).toBe('https://cdn.example.com/x-front.png');
  });

  it('skips photos that are too small and returns null when none pass', async () => {
    let judged = 0;
    const got = await findLaunchPhoto(c, {
      fetchPage: () => page,
      download: () => image(200, 200),
      judge: async () => {
        judged++;
        return '{"ok": true}';
      },
      parse: JSON.parse,
    });
    expect(got).toBeNull();
    expect(judged).toBe(0);
  });

  it('returns null when the official page cannot be read', async () => {
    const got = await findLaunchPhoto(c, {
      fetchPage: () => {
        throw new Error('403');
      },
      download: () => image(1000, 1000),
      judge: async () => '{"ok": true}',
      parse: JSON.parse,
    });
    expect(got).toBeNull();
  });

  it('throws when the model call fails, so the run raises an alert', async () => {
    await expect(
      findLaunchPhoto(c, {
        fetchPage: () => page,
        download: () => image(1000, 1000),
        judge: async () => {
          throw new Error('HTTP 429');
        },
        parse: JSON.parse,
      }),
    ).rejects.toThrow('429');
  });
});

describe('findLaunchPhoto press page fallback', () => {
  const c = { name: 'Example Pad', brand: 'Example', officialUrl: 'https://www.example.com/pad/' };
  const noShare = '<html><head><title>Pad</title></head></html>';
  const press = '<meta property="og:image" content="https://news.example.com/pad-hero.jpg">';
  const big = () =>
    sharp({ create: { width: 1200, height: 900, channels: 3, background: '#ddd' } })
      .png()
      .toBuffer();
  const base = {
    fetchPage: (u: string) => (u.startsWith('https://news.example.com') ? press : noShare),
    download: big,
    judge: async () => '{"ok": true}',
    parse: JSON.parse,
  };

  it('tries brand press pages when the official page has no usable photo', async () => {
    const got = await findLaunchPhoto(c, { ...base, pressPages: async () => ['https://news.example.com/pad-launch'] });
    expect(got?.url).toBe('https://news.example.com/pad-hero.jpg');
  });

  it('ignores pages that are not on the brand site, and does nothing without the fallback', async () => {
    const fetched: string[] = [];
    const io = {
      ...base,
      fetchPage: (u: string) => {
        fetched.push(u);
        return u.includes('retailer') ? press : noShare;
      },
    };
    expect(await findLaunchPhoto(c, { ...io, pressPages: async () => ['https://retailer.com/pad'] })).toBeNull();
    expect(fetched).not.toContain('https://retailer.com/pad');
    expect(await findLaunchPhoto(c, io)).toBeNull();
  });

  it('knows a site from its subdomains', () => {
    expect(siteOf('https://news.samsung.com/us/x')).toBe('samsung.com');
    expect(siteOf('https://www.samsung.co.uk/x')).toBe('samsung.co.uk');
    expect(siteOf('nonsense')).toBe('');
  });
});

describe('upsized', () => {
  it('asks image CDNs for a large copy', () => {
    expect(upsized('https://lh3.googleusercontent.com/abc=w160')).toBe('https://lh3.googleusercontent.com/abc=w2000');
    expect(upsized('https://lh3.googleusercontent.com/abc=s400-c')).toBe('https://lh3.googleusercontent.com/abc=w2000');
    expect(upsized('https://cdn.example.com/p.jpg?w=300&q=80')).toBe('https://cdn.example.com/p.jpg?w=2000&q=80');
    expect(upsized('https://cdn.example.com/p.jpg')).toBeNull();
  });
});

describe('brandOwned', () => {
  it("accepts the brand's own sites and rejects others", () => {
    const site = 'motorola.com';
    expect(brandOwned('https://www.motorola.com/us/x', site, 'Motorola')).toBe(true);
    expect(brandOwned('https://motorolanews.com/press/x', site, 'Motorola')).toBe(true);
    expect(brandOwned('https://blog.google/products/x', 'google.com', 'Google')).toBe(true);
    expect(brandOwned('https://news.samsung.com/us/x', 'samsung.com', 'Samsung')).toBe(true);
    expect(brandOwned('https://www.bestbuy.com/motorola-x', site, 'Motorola')).toBe(false);
    expect(brandOwned('https://motorolafans.com/x', site, 'Motorola')).toBe(false);
  });
});
