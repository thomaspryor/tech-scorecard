#!/usr/bin/env node
// Opens every exported page at 320px (the narrowest phone we support) and fails when any page
// scrolls sideways. Found 2026-12-07: 43 compare pages and 2 product pages were 4-16px too wide,
// which no unit test could see. Run after `npm run build`; CI runs it on every push.
// Chromium: PW_CHROMIUM if set, else Playwright's own download (`npx playwright install chromium`).
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
const { listHtml } = require('./lib/page-size');

const OUT = path.join(__dirname, '..', 'out');
const WIDTH = 320;
const TYPES = /** @type {Record<string,string>} */ ({
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
});

/** Serves out/ the way Vercel does with trailingSlash: /a/ -> out/a/index.html. */
const server = http.createServer((req, res) => {
  let p;
  try {
    p = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(OUT, path.normalize(p));
  if (!file.startsWith(OUT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const addr = server.address();
  const base = `http://127.0.0.1:${addr && typeof addr === 'object' ? addr.port : 0}`;
  const urls = listHtml(OUT)
    .filter((f) => f.endsWith('index.html'))
    .map((f) => '/' + f.replace(/index\.html$/, ''));
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const ctx = await browser.newContext({ viewport: { width: WIDTH, height: 800 } });
  await ctx.route(/\/(ingest|_vercel)\//, (r) => r.abort());
  /** @type {string[]} */
  const wide = [];
  const workers = Array.from({ length: 6 }, async (_, k) => {
    const page = await ctx.newPage();
    for (let i = k; i < urls.length; i += 6) {
      await page.goto(base + urls[i], { waitUntil: 'load' });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 0) wide.push(`${urls[i]} (${over}px too wide)`);
    }
    await page.close();
  });
  await Promise.all(workers);
  await browser.close();
  server.close();
  console.log(`phone width: ${urls.length} pages at ${WIDTH}px, ${wide.length} scroll sideways`);
  if (wide.length) {
    for (const w of wide.sort()) console.error(`- ${w}`);
    process.exit(1);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
