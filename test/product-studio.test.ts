import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { BACKGROUND, BOX, CANVAS, closestRatio, frameProduct, studioPhoto } from '../scripts/lib/product-studio';
import { pickImageModel, withRetry } from '../scripts/lib/models';
import { studioCandidates } from '../scripts/restyle-images';

/** A w x h image on `bg` with a dark rectangle at (x, y) of size rw x rh. */
const scene = (w: number, h: number, bg: string, rect: { x: number; y: number; w: number; h: number }) =>
  sharp({ create: { width: w, height: h, channels: 3, background: bg } })
    .composite([
      {
        input: { create: { width: rect.w, height: rect.h, channels: 3, background: '#203040' } },
        left: rect.x,
        top: rect.y,
      },
    ])
    .png()
    .toBuffer();

const pixel = async (img: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(img).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
};

describe('frameProduct', () => {
  it('centers the product in the box on the studio background', async () => {
    const out = await frameProduct(await scene(1000, 800, '#fbfbfb', { x: 100, y: 300, w: 600, h: 200 }));
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height]).toEqual([CANVAS.width, CANVAS.height]);
    expect(await pixel(out, 5, 5)).toEqual([BACKGROUND.r, BACKGROUND.g, BACKGROUND.b]);
    // A wide product fills the box's width: its left edge sits at the box's left edge.
    const left = Math.round((CANVAS.width - BOX.width) / 2);
    const mid = CANVAS.height / 2;
    expect((await pixel(out, left + 3, mid))[0]).toBeLessThan(80);
    expect((await pixel(out, left - 3, mid))[0]).toBeGreaterThan(200);
  });

  it('rejects a product cut off at the edge', async () => {
    await expect(frameProduct(await scene(800, 800, '#ffffff', { x: 0, y: 200, w: 400, h: 200 }))).rejects.toThrow(
      /edge/,
    );
  });

  it('rejects a background that is not white', async () => {
    await expect(frameProduct(await scene(800, 800, '#101010', { x: 200, y: 200, w: 100, h: 100 }))).rejects.toThrow(
      /not white/,
    );
  });

  it('rejects an empty image', async () => {
    await expect(
      frameProduct(
        await sharp({ create: { width: 400, height: 400, channels: 3, background: '#fff' } })
          .png()
          .toBuffer(),
      ),
    ).rejects.toThrow();
  });
});

describe('studioPhoto', () => {
  const c = { name: 'Example X', brand: 'Example', category: 'phone' };
  const good = () => scene(900, 1200, '#ffffff', { x: 300, y: 300, w: 300, h: 600 });
  const parse = (t: string) => JSON.parse(t);
  const pass = JSON.stringify({
    source_has_product: true,
    same_product: true,
    clean: true,
    whole: true,
    realistic: true,
  });

  it('returns the framed edit when the check passes', async () => {
    const r = await studioPhoto(c, await good(), {
      edit: async () => ({ image: await good(), model: 'm' }),
      judge: async (_p, jpegs) => {
        expect(jpegs).toHaveLength(2);
        return pass;
      },
      parse,
    });
    expect(r.ok).toBe(true);
  });

  it('stops at once when both checks say the original shows no product', async () => {
    let edits = 0;
    const r = await studioPhoto(c, await good(), {
      edit: async () => (edits++, { image: await good(), model: 'm' }),
      judge: async () => JSON.stringify({ source_has_product: false, shows_product: false, reason: 'a logo' }),
      parse,
    });
    expect(r).toMatchObject({ ok: false, noProduct: true });
    expect(edits).toBe(1);
  });

  it('keeps the photo when the second check sees the product', async () => {
    const r = await studioPhoto(c, await good(), {
      edit: async () => ({ image: await good(), model: 'm' }),
      judge: async (_p, jpegs) =>
        jpegs.length === 1
          ? JSON.stringify({ shows_product: true })
          : JSON.stringify({ source_has_product: false, reason: 'a screen' }),
      parse,
    });
    expect(r).toMatchObject({ ok: false, noProduct: false });
  });

  it('tries again, then gives up, when the result differs from the original', async () => {
    let edits = 0;
    const r = await studioPhoto(c, await good(), {
      edit: async () => (edits++, { image: await good(), model: 'm' }),
      judge: async () => JSON.stringify({ source_has_product: true, same_product: false, reason: 'camera moved' }),
      parse,
    });
    expect(r).toMatchObject({ ok: false, noProduct: false });
    expect(edits).toBe(3);
  });

  it('does not judge an edit that cannot be framed', async () => {
    let judged = 0;
    const r = await studioPhoto(c, await good(), {
      edit: async () => ({ image: await scene(800, 800, '#000', { x: 1, y: 1, w: 10, h: 10 }), model: 'm' }),
      judge: async () => (judged++, pass),
      parse,
    });
    expect(r.ok).toBe(false);
    expect(judged).toBe(0);
  });
});

describe('closestRatio', () => {
  it('matches the photo shape', () => {
    expect(closestRatio(1920, 1080)).toBe('16:9');
    expect(closestRatio(1000, 1000)).toBe('1:1');
    expect(closestRatio(900, 1200)).toBe('3:4');
    expect(closestRatio(1200, 1000)).toBe('5:4');
  });
});

describe('pickImageModel', () => {
  it('prefers a pro image model, then the newest, and skips non-image models', () => {
    expect(
      pickImageModel([
        { name: 'models/gemini-3.1-pro-preview' },
        { name: 'models/gemini-3.1-flash-image' },
        { name: 'models/gemini-3-pro-image-preview' },
        { name: 'models/gemini-2.5-flash-image' },
        { name: 'models/imagen-4.0-generate-001' },
      ]),
    ).toBe('gemini-3-pro-image-preview');
    expect(pickImageModel([{ name: 'models/gemini-3-pro-image' }, { name: 'models/gemini-3-pro-image-preview' }])).toBe(
      'gemini-3-pro-image',
    );
    expect(pickImageModel([{ name: 'models/gemini-3.1-pro-preview' }])).toBeNull();
  });
});

describe('studioCandidates', () => {
  const img = { src: '', thumb: '', alt: '', credit: '', sourceUrl: '' };
  const products = [
    { slug: 'a', image: img },
    { slug: 'b', image: img },
    { slug: 'c' },
    { slug: 'd', image: img },
    { slug: 'e', image: img },
  ];
  const state = {
    b: { version: 1, ok: true, date: '2026-12-01', source: 'h' },
    d: { version: 1, ok: false, date: '2026-12-10', source: 'h' },
    e: { version: 1, ok: false, date: '2026-11-01', source: 'h' },
  };
  const hash = () => 'h';

  it('takes new photos and failed ones due a retry, never products without a photo', () => {
    expect(studioCandidates(products, state, { today: '2026-12-12', hash }).map((p) => p.slug)).toEqual(['a', 'e']);
  });

  it('takes a product again at once when its original photo changed', () => {
    const changed = (slug: string) => (slug === 'd' ? 'new' : 'h');
    expect(studioCandidates(products, state, { today: '2026-12-12', hash: changed }).map((p) => p.slug)).toEqual([
      'a',
      'd',
      'e',
    ]);
  });

  it('redoes the named products on request', () => {
    expect(studioCandidates(products, state, { slugs: ['b', 'c'], redo: true, hash }).map((p) => p.slug)).toEqual([
      'b',
    ]);
  });
});

describe('withRetry', () => {
  it('retries rate limits and server errors, not other errors', async () => {
    let n = 0;
    const flaky = async () => {
      if (n++ < 2) throw new Error('HTTP 503: overloaded');
      return 'ok';
    };
    expect(await withRetry(flaky, [1, 1])).toBe('ok');
    let m = 0;
    await expect(
      withRetry(async () => {
        m++;
        throw new Error('HTTP 400: bad request');
      }, [1, 1]),
    ).rejects.toThrow('400');
    expect(m).toBe(1);
  });
});

describe('fingerprintPhotos', () => {
  it('renames the newest photo to a content-hashed name and points the product at it', async () => {
    const fs = await import('fs');
    const os = await import('os');
    const path = await import('path');
    const { fingerprintPhotos } = await import('../scripts/lib/product-image');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-'));
    const folder = path.join(dir, 'x');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'main-0000000000.webp'), 'old');
    fs.writeFileSync(path.join(folder, 'thumb-0000000000.webp'), 'old');
    fs.writeFileSync(path.join(folder, 'main.webp'), 'new main');
    fs.writeFileSync(path.join(folder, 'thumb.webp'), 'new thumb');
    const products = [{ slug: 'x', image: { src: '/images/products/x/main-0000000000.webp', thumb: 't' } }];
    expect(fingerprintPhotos(products, dir)).toBe(1);
    const files = fs.readdirSync(folder).sort();
    expect(files).toHaveLength(2);
    expect(files[0]).toMatch(/^main-[a-f0-9]{10}\.webp$/);
    expect(products[0].image.src).toBe(`/images/products/x/${files[0]}`);
    expect(products[0].image.thumb).toBe(`/images/products/x/${files[1]}`);
    // Nothing new: nothing changes.
    expect(fingerprintPhotos(products, dir)).toBe(0);
  });
});
