// The "studio" look for product photos: every product shown the same way, as a single clean cutout, centered at the
// same size on the same light background, in a 3:4 tile. Press photos arrive in every style (dark promo art, marketing
// banners with headlines, color lineups, hands holding the device), so an image model retouches each one into a plain
// packshot, the framing is then done here by code (so it is identical for every product), and a second model compares
// the result with the original and rejects anything that is not the same product, unaltered. A rejected photo keeps
// its previous version; a source that shows no product at all is dropped so the photo search looks again.
// docs/IMAGES.md has the rules; scripts/restyle-images.js runs it.
/** sharp, loaded on first use so scripts that never touch a photo run without it installed. */
const sharp = (/** @type {any} */ input, /** @type {any} */ opts = undefined) =>
  /** @type {any} */ (require('sharp'))(input, opts);

/** Bump to redo every product's photo (a prompt or framing change). */
const STUDIO_VERSION = 1;
/** The tile background, also used by the site's ProductImage tile and the no-photo placeholder. */
const BACKGROUND = { r: 243, g: 243, b: 245 };
const BACKGROUND_HEX = '#f3f3f5';
/** Output canvas (3:4) and the box the product is fitted into, so every product sits at the same size. */
const CANVAS = { width: 1200, height: 1600 };
const BOX = { width: Math.round(CANVAS.width * 0.84), height: Math.round(CANVAS.height * 0.74) };
/** How far a pixel may be from the background before it counts as product (0 to 255). */
const TRIM_THRESHOLD = 14;

/**
 * The instruction for the image model.
 * @param {{name: string, brand: string, category?: string}} c
 */
function editPrompt(c) {
  return `Retouch this official press photo of the ${c.brand} product "${c.name}"${c.category ? ` (a ${c.category})` : ''} into a clean catalog packshot.

Output: the product alone on a pure white (#FFFFFF) seamless background.

Rules:
- Keep the product exactly as it appears in the photo, seen from the same angle: same model, shape, proportions, color and finish, materials, buttons, ports, camera layout, the logos and markings printed on the device itself, and whatever its screen shows. Do not redesign, restyle or "improve" it, and do not invent parts.
- Remove everything that is not the product: background, scenery, props, hands and people, marketing text, headlines, prices, badges, awards, banners, watermarks, other products, reflections and floor shadows.
- If the photo shows several units of the product (a lineup of colors, or front and back views), keep only the single most prominent unit, complete. Pieces that come with the product stay with it (for example both earbuds and their case).
- Show the whole product, centered, with a wide empty margin on every side; nothing may touch the edge of the image.
- Soft, even studio lighting. No cast shadow, no reflection, no gradient, no border, no added text.`;
}

/**
 * The instruction for the checking model, shown the original (image 1) and the framed result (image 2).
 * @param {{name: string, brand: string}} c
 */
function judgePrompt(c) {
  return `Image 1 is an official photo of the ${c.brand} product "${c.name}". Image 2 is meant to show that same product, cut out onto a plain light background for a review site. Check strictly:
- source_has_product: does image 1 actually show the product itself, so that a shopper could tell what it looks like? (false for a logo, a wordmark, abstract art or a box, or when a logo or graphic covers most of the product)
- same_product: is the product in image 2 the same product as in image 1, with the same shape, proportions, color, camera, button and port layout and markings? Lighting changes are fine; any redesigned, added, missing or distorted part is not.
- clean: does image 2 show only the product (one unit, with any pieces that come with it) on a plain background, with no text overlays, hands, props or other products?
- whole: is the product complete, nothing cut off?
- realistic: does image 2 look like a real photo, without warped geometry, melted details or garbled lettering on the device?
Reply JSON only: {"source_has_product": true or false, "same_product": true or false, "clean": true or false, "whole": true or false, "realistic": true or false, "reason": "a few words"}`;
}

/**
 * The photo with a margin of its own background color on every side, so a product that fills the frame (a TV in a
 * banner) has room to be shown whole once retouched.
 * @param {Buffer} input
 */
async function withMargin(input) {
  const flat = await sharp(input)
    .flatten({ background: '#fff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const [r, g, b] = cornerMedian(flat.data, flat.info.width, flat.info.height);
  const m = Math.round(Math.max(flat.info.width, flat.info.height) * 0.1);
  return sharp(flat.data, { raw: { width: flat.info.width, height: flat.info.height, channels: 3 } })
    .extend({ top: m, bottom: m, left: m, right: m, background: { r, g, b } })
    .png()
    .toBuffer();
}

/**
 * The second check before a photo is removed: does the original, on its own, show the product?
 * @param {{name: string, brand: string}} c
 */
function sourcePrompt(c) {
  return `This image is from the official ${c.brand} website and is supposed to show the product "${c.name}". Does it show the product itself, so that a shopper could tell what it looks like? A product with a picture on its screen counts. A logo, a wordmark, abstract art, packaging, or a product almost entirely hidden behind a graphic does not.
Reply JSON only: {"shows_product": true or false, "reason": "a few words"}`;
}

/** A JPEG copy for a model (white behind any transparency, at most `width` wide). @param {Buffer} input @param {number} [width] */
async function toJpeg(input, width = 1536) {
  return sharp(input)
    .flatten({ background: '#fff' })
    .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
}

/** Median color of the four 12px corners of an RGB raw buffer. @param {Buffer} data @param {number} w @param {number} h */
function cornerMedian(data, w, h) {
  /** @type {number[][]} */
  const ch = [[], [], []];
  const n = Math.min(12, w, h);
  for (const [x0, y0] of [
    [0, 0],
    [w - n, 0],
    [0, h - n],
    [w - n, h - n],
  ])
    for (let y = y0; y < y0 + n; y++)
      for (let x = x0; x < x0 + n; x++) for (let c = 0; c < 3; c++) ch[c].push(data[(y * w + x) * 3 + c]);
  return ch.map((v) => v.sort((a, b) => a - b)[v.length >> 1]);
}

/**
 * Frames a retouched packshot the same way for every product: evens out a near-white background to pure white,
 * crops to the product, fits it into BOX on a CANVAS, and tints the white to BACKGROUND. Throws (with a reason) when
 * the background is not white or the product touches the edge of the image (cut off).
 * @param {Buffer} input
 * @returns {Promise<Buffer>} PNG, CANVAS sized
 */
async function frameProduct(input) {
  const { data, info } = await sharp(input)
    .flatten({ background: '#fff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const bg = cornerMedian(data, info.width, info.height);
  if (Math.min(...bg) < 225) throw new Error(`background is not white (rgb ${bg.join(',')})`);
  // Scale each channel so the background becomes exactly 255; the product changes by at most a few percent.
  const white = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .linear(
      bg.map((v) => 255 / v),
      [0, 0, 0],
    )
    .png()
    .toBuffer();
  let trimmed;
  try {
    trimmed = await sharp(white)
      .trim({ background: '#ffffff', threshold: TRIM_THRESHOLD })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new Error('no product found on the background');
  }
  const t = trimmed.info;
  const left = -(t.trimOffsetLeft || 0);
  const top = -(t.trimOffsetTop || 0);
  const margin = 2;
  if (
    left <= margin ||
    top <= margin ||
    left + t.width >= info.width - margin ||
    top + t.height >= info.height - margin
  )
    throw new Error('the product touches the edge of the image (cut off)');
  if (t.width * t.height < info.width * info.height * 0.01) throw new Error('the product is too small to frame');
  const product = await sharp(trimmed.data).resize({ width: BOX.width, height: BOX.height, fit: 'inside' }).toBuffer({
    resolveWithObject: true,
  });
  const canvas = await sharp({ create: { ...CANVAS, channels: 3, background: '#ffffff' } })
    .composite([
      {
        input: product.data,
        left: Math.round((CANVAS.width - product.info.width) / 2),
        top: Math.round((CANVAS.height - product.info.height) / 2),
      },
    ])
    .png()
    .toBuffer();
  // Multiplying by the background color turns the white into BACKGROUND and leaves the product all but unchanged.
  return sharp(canvas)
    .linear([BACKGROUND.r / 255, BACKGROUND.g / 255, BACKGROUND.b / 255], [0, 0, 0])
    .png()
    .toBuffer();
}

/** Aspect ratios the image model can return. */
const RATIOS = ['1:1', '3:4', '4:3', '2:3', '3:2', '4:5', '5:4', '9:16', '16:9'];

/**
 * The supported aspect ratio closest to the photo's own, so a wide product (a TV, a laptop) is not squeezed into a
 * tall frame where it would touch the edges. The framing step makes every result 3:4 anyway.
 * @param {number} width
 * @param {number} height
 */
function closestRatio(width, height) {
  const target = Math.log(width / height);
  const value = (/** @type {string} */ r) => {
    const [a, b] = r.split(':').map(Number);
    return Math.abs(Math.log(a / b) - target);
  };
  return RATIOS.reduce((best, r) => (value(r) < value(best) ? r : best));
}

/** How often the image model is asked before a photo is given up on for this run. */
const ATTEMPTS = 3;

/**
 * The studio version of one product photo.
 * @param {{name: string, brand: string, category?: string}} c
 * @param {Buffer} source the original photo
 * @param {{
 *   edit: (prompt: string, jpeg: Buffer, aspectRatio: string) => Promise<{image: Buffer, model: string}>,
 *   judge: (prompt: string, jpegs: Buffer[]) => Promise<string>,
 *   parse: (text: string) => any,
 *   log?: (msg: string) => void,
 * }} io
 * @returns {Promise<{ok: true, image: Buffer, model: string} | {ok: false, noProduct: boolean, reason: string}>}
 */
async function studioPhoto(c, source, io) {
  const log = io.log || (() => {});
  const original = await toJpeg(source);
  const padded = await toJpeg(await withMargin(source));
  const { width = 1, height = 1 } = await sharp(padded).metadata();
  const ratio = closestRatio(width, height);
  let reason = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    // A failing model call throws: an outage must reach the run's alert, not read as a rejected photo.
    const { image, model } = await io.edit(editPrompt(c), padded, ratio);
    let framed;
    try {
      framed = await frameProduct(image);
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e);
      log(`  attempt ${attempt}: ${reason}`);
      continue;
    }
    const v = io.parse(await io.judge(judgePrompt(c), [original, await toJpeg(framed, 1024)]));
    // Removing a photo needs a second, separate look at the original alone that agrees.
    if (v?.source_has_product === false) {
      const second = io.parse(await io.judge(sourcePrompt(c), [original]));
      if (second?.shows_product === false)
        return {
          ok: false,
          noProduct: true,
          reason: `the original shows no product (${second.reason || v.reason || ''})`,
        };
    }
    if (v && ['same_product', 'clean', 'whole', 'realistic'].every((k) => v[k] === true))
      return { ok: true, image: framed, model };
    reason = `check failed: ${v?.reason || 'no answer'}`;
    log(`  attempt ${attempt}: ${reason}`);
  }
  return { ok: false, noProduct: false, reason };
}

module.exports = {
  STUDIO_VERSION,
  BACKGROUND,
  BACKGROUND_HEX,
  CANVAS,
  BOX,
  editPrompt,
  judgePrompt,
  closestRatio,
  frameProduct,
  studioPhoto,
};
