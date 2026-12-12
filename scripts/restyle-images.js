#!/usr/bin/env node
// Gives product photos the site's uniform "studio" look (scripts/lib/product-studio.js, docs/IMAGES.md): each one
// retouched into a single clean cutout, framed the same way on the same light background, and checked against the
// original by a second model. Runs daily from refresh-pipeline.sh for new photos and photos still on an older look.
//   node scripts/restyle-images.js [--limit=15] [--slug=a,b] [--redo] [--concurrency=3] [--problems=file] [--dry-run]
// --redo restyles the chosen products even when they are current; --problems appends failures to that file (the
// refresh's problems.txt). Needs GEMINI_API_KEY.
// Results are kept in data/photo-studio.json (per product: look version, outcome, reason, date). A photo the check
// rejects keeps its current version (framed by code when its background is plain white) and is tried again after
// RETRY_DAYS (2 days after an error). A photo whose original shows no product at all (a logo, a banner; two separate
// checks must agree) is removed, its original moved to assets/product-photos/rejected/, so the product shows the
// no-photo tile and the daily photo search looks for a real one. Only every call failing is reported as a problem.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR, loadData, writeData } = require('./lib/data-files');
const { geminiImageEdit, geminiImagesText, parseJsonReply } = require('./lib/models');
const {
  currentMainPhoto,
  fingerprintPhotos,
  sourcePath,
  saveSourcePhoto,
  writeStudioImage,
  removeProductImage,
} = require('./lib/product-image');
const { STUDIO_VERSION, studioPhoto, frameProduct } = require('./lib/product-studio');

const STATE_FILE = path.join(DATA_DIR, 'photo-studio.json');
const RETRY_DAYS = 14;
const TODAY = new Date().toISOString().slice(0, 10);

/** @typedef {{version: number, ok: boolean, how?: 'studio' | 'framed' | 'kept', reason?: string, date: string, model?: string, source?: string, noProduct?: boolean, error?: boolean}} StudioEntry */

/** Short fingerprint of a product's kept original, so a new photo is restyled at once. "" when there is none yet. @param {string} slug */
function sourceHash(slug) {
  const f = sourcePath(slug);
  return fs.existsSync(f) ? crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 12) : '';
}

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const a of argv) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a);
    if (m) out[m[1]] = m[2] ?? '1';
  }
  return out;
}

/** @param {string} date @param {number} days */
const addDays = (date, days) => new Date(Date.parse(date) + days * 864e5).toISOString().slice(0, 10);

/**
 * The products whose photo should be (re)done now, in data order: no entry for the current look and the current
 * original (a new photo counts as new), or a failed one older than RETRY_DAYS. Products without a photo are left to
 * the photo search.
 * @param {{slug: string, image?: unknown}[]} products
 * @param {Record<string, StudioEntry>} state
 * @param {{slugs?: string[], redo?: boolean, today?: string, hash?: (slug: string) => string}} [opts]
 */
function studioCandidates(products, state, { slugs, redo = false, today = TODAY, hash = sourceHash } = {}) {
  return products.filter((p) => {
    if (!p.image) return false;
    const s = state[p.slug];
    const stale = !s || s.version !== STUDIO_VERSION || (s.source || '') !== hash(p.slug);
    if (slugs) return slugs.includes(p.slug) && (redo || stale || !s.ok);
    if (redo || stale) return true;
    // The same photo that was judged to show no product, found again by the photo search: drop it again at once.
    if (s.noProduct) return true;
    return !s.ok && s.date <= addDays(today, -(s.error ? 2 : RETRY_DAYS));
  });
}

/**
 * Runs `fn` over `items`, at most `n` at a time.
 * @template T
 * @param {T[]} items
 * @param {number} n
 * @param {(item: T) => Promise<void>} fn
 */
async function pool(items, n, fn) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

/** Days before a product whose model call errored (an outage, a refused image) is tried again. */
const ERROR_RETRY_DAYS = 2;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  /** @type {Record<string, StudioEntry>} */
  const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
  const data = loadData();
  // Products whose photo is gone (dropped again, or removed) take their entry with them, except a "no product"
  // verdict, which is kept so the same junk photo found again is recognized at once.
  const withPhoto = new Set(data.products.filter((p) => p.image).map((p) => p.slug));
  for (const slug of Object.keys(state)) if (!withPhoto.has(slug) && !state[slug].noProduct) delete state[slug];
  const save = () => {
    const sorted = Object.fromEntries(Object.entries(state).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(STATE_FILE, JSON.stringify(sorted, null, 2) + '\n');
  };
  save();
  const todo = studioCandidates(data.products, state, {
    slugs: args.slug ? args.slug.split(',') : undefined,
    redo: !!args.redo,
  }).slice(0, Number(args.limit || 15));
  console.log(`studio: ${todo.length} photo(s) to do`);
  if (!todo.length || args['dry-run']) return;

  /** @type {string[]} */
  const errors = [];
  await pool(todo, Number(args.concurrency || 3), async (p) => {
    const log = (/** @type {string} */ m) => console.log(`${p.slug}:${m}`);
    /** @type {string} */
    let hash = '';
    try {
      // Photos from before the originals were kept: the current file is the original (it was only resized and framed).
      if (!fs.existsSync(sourcePath(p.slug))) {
        const current = currentMainPhoto(p.slug);
        if (!current) throw new Error('no photo file found');
        await saveSourcePhoto(p.slug, fs.readFileSync(current));
      }
      const source = fs.readFileSync(sourcePath(p.slug));
      hash = sourceHash(p.slug);
      const r = await studioPhoto(p, source, {
        edit: (prompt, jpeg, aspectRatio) => geminiImageEdit(prompt, jpeg, { aspectRatio }),
        judge: geminiImagesText,
        parse: parseJsonReply,
        log,
      });
      if (r.ok) {
        await writeStudioImage(p.slug, r.image);
        state[p.slug] = { version: STUDIO_VERSION, ok: true, how: 'studio', date: TODAY, model: r.model, source: hash };
        console.log(`${p.slug}: studio photo written`);
      } else if (r.noProduct) {
        // The photo goes; its original is moved aside (not deleted) and the photo search looks for a real one.
        const product = data.products.find((x) => x.slug === p.slug);
        if (product) delete product.image;
        writeData(DATA_DIR, { products: data.products });
        fs.mkdirSync(path.join(SOURCES_DIR, 'rejected'), { recursive: true });
        fs.renameSync(sourcePath(p.slug), path.join(SOURCES_DIR, 'rejected', `${p.slug}.webp`));
        removeProductImage(p.slug);
        state[p.slug] = {
          version: STUDIO_VERSION,
          ok: false,
          how: 'kept',
          noProduct: true,
          reason: r.reason,
          date: TODAY,
          source: hash,
        };
        console.log(`${p.slug}: ${r.reason}; photo removed so the search looks again`);
      } else {
        // The model could not do it: a plain white-background original is at least framed like the others.
        let how = /** @type {'framed' | 'kept'} */ ('kept');
        try {
          await writeStudioImage(p.slug, await frameProduct(source));
          how = 'framed';
        } catch {
          // Not a plain background: the current file stays as it is.
        }
        state[p.slug] = { version: STUDIO_VERSION, ok: false, how, reason: r.reason, date: TODAY, source: hash };
        console.log(
          `${p.slug}: not restyled (${r.reason}); ${how === 'framed' ? 'original framed' : 'current photo kept'}`,
        );
      }
    } catch (e) {
      // An outage, a refused image or a bad file: recorded, tried again in ERROR_RETRY_DAYS, current photo kept.
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`The studio photo for ${p.name} failed: ${msg}`);
      state[p.slug] = {
        version: STUDIO_VERSION,
        ok: false,
        how: 'kept',
        error: true,
        reason: msg.slice(0, 200),
        date: TODAY,
        source: hash,
      };
      console.log(`${p.slug}: failed (${msg})`);
    }
    save(); // after every product, so a run cut off by its time limit loses nothing it paid for
  });

  // New files get content-hashed names, so visitors see them at once (no cached old photo).
  if (fingerprintPhotos(data.products)) writeData(DATA_DIR, { products: data.products });
  console.log(`studio: ${todo.length - errors.length} of ${todo.length} done`);
  // Single failures are retried quietly. Every product failing means the model or key is broken: report it.
  if (errors.length && errors.length === todo.length) {
    if (args.problems)
      fs.appendFileSync(args.problems, `Every product photo studio call failed, first: ${errors[0]}\n`);
    for (const m of errors) console.error(m);
    process.exit(1);
  }
}

if (require.main === module)
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });

module.exports = { studioCandidates, sourceHash };
