#!/usr/bin/env node
// Gives product photos the site's uniform "studio" look (scripts/lib/product-studio.js, docs/IMAGES.md): each one
// retouched into a single clean cutout, framed the same way on the same light background, and checked against the
// original by a second model. Runs daily from refresh-pipeline.sh for new photos and photos still on an older look.
//   node scripts/restyle-images.js [--limit=15] [--slug=a,b] [--redo] [--concurrency=3] [--problems=file] [--dry-run]
// --redo restyles the chosen products even when they are current; --problems appends failures to that file (the
// refresh's problems.txt). Needs GEMINI_API_KEY.
// Results are kept in data/photo-studio.json (per product: look version, outcome, reason, date). A photo the check
// rejects keeps its current version (framed by code when its background is plain white) and is tried again after
// RETRY_DAYS; a photo whose original shows no product at all (a logo, a banner) is removed, so the product shows the
// no-photo tile and the daily photo search looks for a real one.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR, loadData, writeData } = require('./lib/data-files');
const { geminiImageEdit, geminiImagesText, parseJsonReply } = require('./lib/models');
const {
  IMAGES_DIR,
  sourcePath,
  saveSourcePhoto,
  writeStudioImage,
  removeProductImage,
} = require('./lib/product-image');
const { STUDIO_VERSION, studioPhoto, frameProduct } = require('./lib/product-studio');

const STATE_FILE = path.join(DATA_DIR, 'photo-studio.json');
const RETRY_DAYS = 14;
const TODAY = new Date().toISOString().slice(0, 10);

/** @typedef {{version: number, ok: boolean, how?: 'studio' | 'framed' | 'kept', reason?: string, date: string, model?: string, source?: string}} StudioEntry */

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
    return !s.ok && s.date <= addDays(today, -RETRY_DAYS);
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  /** @type {Record<string, StudioEntry>} */
  const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
  const data = loadData();
  const todo = studioCandidates(data.products, state, {
    slugs: args.slug ? args.slug.split(',') : undefined,
    redo: !!args.redo,
  }).slice(0, Number(args.limit || 15));
  console.log(`studio: ${todo.length} photo(s) to do`);
  if (!todo.length || args['dry-run']) return;

  /** @type {string[]} */
  const problems = [];
  /** @type {string[]} */
  const dropped = [];
  await pool(todo, Number(args.concurrency || 3), async (p) => {
    // Photos from before the originals were kept: the current file is the original (it was only resized and framed).
    if (!fs.existsSync(sourcePath(p.slug)))
      await saveSourcePhoto(p.slug, fs.readFileSync(path.join(IMAGES_DIR, p.slug, 'main.webp')));
    const source = fs.readFileSync(sourcePath(p.slug));
    const hash = sourceHash(p.slug);
    const log = (/** @type {string} */ m) => console.log(`${p.slug}:${m}`);
    try {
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
        return;
      }
      if (r.noProduct) {
        dropped.push(p.slug);
        state[p.slug] = {
          version: STUDIO_VERSION,
          ok: false,
          how: 'kept',
          reason: r.reason,
          date: TODAY,
          source: hash,
        };
        console.log(`${p.slug}: ${r.reason}; photo removed so the search looks again`);
        return;
      }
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
    } catch (e) {
      // An API outage or a bad file: leave this product for the next run and say so.
      problems.push(`The studio photo for ${p.name} failed: ${e instanceof Error ? e.message : e}`);
      console.log(`${p.slug}: failed (${e instanceof Error ? e.message : e})`);
    }
  });

  if (dropped.length) {
    for (const p of data.products) if (dropped.includes(p.slug)) delete p.image;
    for (const slug of dropped) removeProductImage(slug);
    writeData(DATA_DIR, { products: data.products });
  }
  const sorted = Object.fromEntries(Object.entries(state).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(STATE_FILE, JSON.stringify(sorted, null, 2) + '\n');
  if (args.problems && problems.length) fs.appendFileSync(args.problems, problems.join('\n') + '\n');
  const done = todo.length - problems.length;
  console.log(`studio: ${done} of ${todo.length} done`);
  // Every product failing means the model or key is broken, not the photos: fail so the run's alert says so.
  if (problems.length && problems.length === todo.length) {
    for (const m of problems) console.error(m);
    process.exit(1);
  }
}

if (require.main === module)
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });

module.exports = { studioCandidates, sourceHash };
