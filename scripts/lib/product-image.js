// Writing a product photo to public/images/products/<slug>/ (main.webp and thumb.webp), shared by
// add-product-image.js (by hand) and refresh.js (new launches). Resizing and WebP conversion only:
// `trim` crops away empty background around the product (never into it), `pad` centers it on a 3:4
// canvas in the photo's own background color (for dark backgrounds a light tile would show as a box).
const fs = require('fs');
const path = require('path');
/** sharp, loaded on first use so scripts that never touch a photo run without it installed. */
const sharp = (/** @type {any} */ input) => /** @type {any} */ (require('sharp'))(input);

const IMAGES_DIR = path.join(__dirname, '..', '..', 'public', 'images', 'products');
/** The original photo of each product (<slug>.webp), kept out of public/ so the studio look can be redone from it. */
const SOURCES_DIR = path.join(__dirname, '..', '..', 'assets', 'product-photos');

/** Path of a product's kept original photo. @param {string} slug */
const sourcePath = (slug) => path.join(SOURCES_DIR, `${slug}.webp`);

/**
 * Keeps the original photo (at most 1600px, high quality WebP) for the studio step (scripts/lib/product-studio.js).
 * @param {string} slug
 * @param {Buffer} input
 */
async function saveSourcePhoto(slug, input) {
  fs.mkdirSync(SOURCES_DIR, { recursive: true });
  await sharp(input)
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 90 })
    .toFile(sourcePath(slug));
}

/**
 * Writes main.webp (800x1067) and thumb.webp (300x400) from a framed studio image (already 3:4).
 * @param {string} slug
 * @param {Buffer} framed
 */
async function writeStudioImage(slug, framed) {
  const dir = path.join(IMAGES_DIR, slug);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, width] of /** @type {const} */ ([
    ['main', 800],
    ['thumb', 300],
  ]))
    await sharp(framed)
      .resize({ width, height: Math.round((width * 4) / 3), fit: 'fill' })
      .webp({ quality: 84 })
      .toFile(path.join(dir, `${name}.webp`));
}

/** The photo's background color: the median of its top-left corner pixels. @param {Buffer} input */
async function cornerColor(input) {
  const { data } = await sharp(input)
    .flatten({ background: '#fff' })
    .extract({ left: 0, top: 0, width: 8, height: 8 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const med = (/** @type {number} */ c) => {
    const v = [];
    for (let i = c; i < data.length; i += 3) v.push(data[i]);
    return v.sort((a, b) => a - b)[v.length >> 1];
  };
  return { r: med(0), g: med(1), b: med(2), alpha: 1 };
}

/** True when the photo's background is dark enough that it should be padded rather than trimmed. @param {Buffer} input */
async function hasDarkBackground(input) {
  const { r, g, b } = await cornerColor(input);
  return 0.299 * r + 0.587 * g + 0.114 * b < 80;
}

/**
 * Writes main.webp (800px wide at most) and thumb.webp (300px wide at most) for `slug`.
 * @param {string} slug
 * @param {Buffer} input
 * @param {{trim?: boolean, pad?: boolean}} [opts]
 * @returns {Promise<{src: string, thumb: string, bytes: number}>}
 */
async function writeProductImage(slug, input, { trim = false, pad = false } = {}) {
  const dir = path.join(IMAGES_DIR, slug);
  fs.mkdirSync(dir, { recursive: true });
  // The original is kept so the daily studio step (scripts/restyle-images.js) can give it the site's uniform look.
  await saveSourcePhoto(slug, input);
  let source = input;
  if (trim) {
    // Crop empty margins, then leave 6% breathing room so the product never touches the tile edge.
    const trimmed = await sharp(input).trim({ threshold: 12 }).toBuffer({ resolveWithObject: true });
    const gap = Math.round(Math.max(trimmed.info.width, trimmed.info.height) * 0.06);
    const meta = await sharp(input).metadata();
    const edge = meta.hasAlpha ? { r: 255, g: 255, b: 255, alpha: 0 } : await cornerColor(input);
    source = await sharp(trimmed.data)
      .extend({ top: gap, bottom: gap, left: gap, right: gap, background: edge })
      .toBuffer();
  }
  const canvas = pad ? await cornerColor(input) : null;
  for (const [name, width] of /** @type {const} */ ([
    ['main', 800],
    ['thumb', 300],
  ])) {
    const img = sharp(source);
    if (canvas) img.resize({ width, height: Math.round((width * 4) / 3), fit: 'contain', background: canvas });
    else img.resize({ width, withoutEnlargement: true });
    await img.webp({ quality: 82 }).toFile(path.join(dir, `${name}.webp`));
  }
  return {
    src: `/images/products/${slug}/main.webp`,
    thumb: `/images/products/${slug}/thumb.webp`,
    bytes: fs.statSync(path.join(dir, 'main.webp')).size,
  };
}

/** Removes a product's photo folder (a product dropped again after its photo was written). @param {string} slug */
function removeProductImage(slug) {
  if (!/^[a-z0-9-]+$/.test(slug)) return;
  fs.rmSync(path.join(IMAGES_DIR, slug), { recursive: true, force: true });
  fs.rmSync(sourcePath(slug), { force: true });
}

/**
 * Gives every product photo a file name with its content in it (main-<hash>.webp), so a changed photo is a new address
 * and no browser or CDN can keep showing the old one. Writers always write main.webp and thumb.webp; this renames the
 * newest pair, removes older pairs, and points `image.src` and `image.thumb` at the new names. Returns how many
 * products changed. Run after anything that writes photos (scripts/fingerprint-photos.js).
 * @param {{slug: string, image?: {src: string, thumb: string}}[]} products
 * @param {string} [dir]
 */
function fingerprintPhotos(products, dir = IMAGES_DIR) {
  let changed = 0;
  for (const p of products) {
    if (!p.image) continue;
    const folder = path.join(dir, p.slug);
    const main = path.join(folder, 'main.webp');
    const thumb = path.join(folder, 'thumb.webp');
    if (fs.existsSync(main) && fs.existsSync(thumb)) {
      const hash = require('crypto')
        .createHash('sha1')
        .update(fs.readFileSync(main))
        .update(fs.readFileSync(thumb))
        .digest('hex')
        .slice(0, 10);
      for (const f of fs.readdirSync(folder))
        if (/^(main|thumb)-[a-f0-9]+\.webp$/.test(f)) fs.rmSync(path.join(folder, f));
      fs.renameSync(main, path.join(folder, `main-${hash}.webp`));
      fs.renameSync(thumb, path.join(folder, `thumb-${hash}.webp`));
    }
    const files = fs.existsSync(folder) ? fs.readdirSync(folder) : [];
    const m = files.find((f) => /^main-[a-f0-9]+\.webp$/.test(f));
    const t = m && m.replace(/^main-/, 'thumb-');
    if (!m || !t || !files.includes(t)) continue;
    const src = `/images/products/${p.slug}/${m}`;
    const thumbSrc = `/images/products/${p.slug}/${t}`;
    if (p.image.src !== src || p.image.thumb !== thumbSrc) {
      p.image.src = src;
      p.image.thumb = thumbSrc;
      changed++;
    }
  }
  return changed;
}

/** The newest full-size photo file of a product, whatever its name. @param {string} slug */
function currentMainPhoto(slug) {
  const folder = path.join(IMAGES_DIR, slug);
  if (fs.existsSync(path.join(folder, 'main.webp'))) return path.join(folder, 'main.webp');
  const m = fs.existsSync(folder) && fs.readdirSync(folder).find((f) => /^main-[a-f0-9]+\.webp$/.test(f));
  return m ? path.join(folder, m) : null;
}

module.exports = {
  fingerprintPhotos,
  currentMainPhoto,
  IMAGES_DIR,
  SOURCES_DIR,
  sourcePath,
  saveSourcePhoto,
  cornerColor,
  hasDarkBackground,
  writeProductImage,
  writeStudioImage,
  removeProductImage,
};
