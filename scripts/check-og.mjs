#!/usr/bin/env node

/**
 * Build gate for share cards. Runs at the END of the build and exits 1 (loudly)
 * if any indexable page is not shareable the way chat apps need it:
 *
 *   - every URL in dist/sitemap.xml has a built HTML file, and so does every
 *     other built page that is not noindex;
 *   - each such page has og:image (absolute https on this site, with ?v=N),
 *     twitter:card summary_large_image and twitter:image = the same URL,
 *     og:image:width 1200 / height 630 / type matching the real file;
 *   - the file exists in dist, is exactly 1200×630 PNG/JPEG and ≤ 100 KB;
 *   - no two pages share one card (each page and each language has its own).
 *
 *   node scripts/check-og.mjs [--dist dist] [--base https://gembait.com]
 */

import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIST = path.resolve(opt('--dist', 'dist'));
const BASE = opt('--base', 'https://gembait.com').replace(/\/$/, '');
const MAX_BYTES = 100_000;

const errors = [];
const fail = (page, msg) => errors.push(`${page}: ${msg}`);

function htmlFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'og' && e.name !== 'assets' && e.name !== 'images') out.push(...htmlFiles(p)); }
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}

function meta(html, attr, name) {
  const re1 = new RegExp(`<meta[^>]+${attr}=["']${name}["'][^>]*content=["']([^"']*)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*${attr}=["']${name}["']`, 'i');
  const m = html.match(re1) || html.match(re2);
  return m ? m[1].replace(/&amp;/g, '&') : null;
}

function pageFile(url) {
  const p = new URL(url).pathname.replace(/\/$/, '');
  const cands = p ? [path.join(DIST, p, 'index.html'), path.join(DIST, `${p}.html`)] : [path.join(DIST, 'index.html')];
  return cands.find((f) => fs.existsSync(f)) || null;
}

const pages = new Map(); // html file → label
const smPath = path.join(DIST, 'sitemap.xml');
if (!fs.existsSync(smPath)) fail('sitemap.xml', 'missing in dist');
else {
  const locs = [...fs.readFileSync(smPath, 'utf-8').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
  if (!locs.length) fail('sitemap.xml', 'no <loc> entries');
  for (const u of locs) {
    const f = pageFile(u);
    if (!f) fail(u, 'in sitemap but no built HTML file');
    else pages.set(f, u);
  }
}
for (const f of htmlFiles(DIST)) {
  if (pages.has(f)) continue;
  const h = fs.readFileSync(f, 'utf-8');
  const robots = meta(h, 'name', 'robots') || '';
  if (/noindex/i.test(robots)) continue;
  if (/index\.spa\.html$/.test(f)) continue; // raw SPA shell, never served as a page
  pages.set(f, path.relative(DIST, f));
}

const seen = new Map(); // image path → page
const imgCache = new Map();
for (const [file, label] of pages) {
  const h = fs.readFileSync(file, 'utf-8');
  if (/noindex/i.test(meta(h, 'name', 'robots') || '')) { fail(label, 'listed in sitemap but noindex'); continue; }
  const img = meta(h, 'property', 'og:image');
  if (!img) { fail(label, 'no og:image'); continue; }
  if (!img.startsWith(`${BASE}/`)) { fail(label, `og:image not an absolute URL on ${BASE}: ${img}`); continue; }
  if (!/[?&]v=\d+/.test(img)) fail(label, `og:image without ?v=N cache-buster: ${img}`);
  if (meta(h, 'name', 'twitter:image') !== img) fail(label, 'twitter:image differs from og:image');
  if (meta(h, 'name', 'twitter:card') !== 'summary_large_image') fail(label, 'twitter:card is not summary_large_image');
  if (meta(h, 'property', 'og:image:width') !== '1200' || meta(h, 'property', 'og:image:height') !== '630') fail(label, 'og:image:width/height not 1200/630');
  if (!meta(h, 'property', 'og:image:alt')) fail(label, 'no og:image:alt');
  const rel = new URL(img).pathname;
  if (seen.has(rel)) fail(label, `shares its card ${rel} with ${seen.get(rel)}`);
  else seen.set(rel, label);
  const f = path.join(DIST, decodeURIComponent(rel));
  if (!fs.existsSync(f)) { fail(label, `card file missing: ${rel}`); continue; }
  if (!imgCache.has(f)) {
    const size = fs.statSync(f).size;
    const m = await sharp(f).metadata().catch((e) => ({ err: e.message }));
    imgCache.set(f, { size, ...m });
  }
  const c = imgCache.get(f);
  if (c.err) { fail(label, `card unreadable ${rel}: ${c.err}`); continue; }
  if (c.size > MAX_BYTES) fail(label, `card ${rel} is ${c.size} bytes > ${MAX_BYTES} (WhatsApp crops heavy previews)`);
  if (c.width !== 1200 || c.height !== 630) fail(label, `card ${rel} is ${c.width}×${c.height}, not 1200×630`);
  const type = { png: 'image/png', jpeg: 'image/jpeg' }[c.format];
  if (!type) fail(label, `card ${rel} is ${c.format}, not PNG/JPEG`);
  else if (meta(h, 'property', 'og:image:type') !== type) fail(label, `og:image:type ${meta(h, 'property', 'og:image:type')} but file is ${type}`);
}

if (errors.length) {
  console.error(`\n✖ OG CHECK FAILED — ${errors.length} problem(s) on ${pages.size} pages:`);
  for (const e of errors.slice(0, 60)) console.error(`  - ${e}`);
  if (errors.length > 60) console.error(`  … and ${errors.length - 60} more`);
  console.error('Fix scripts/generate-og-images.mjs / src/seo/ogPaths.js, then rebuild.\n');
  process.exit(1);
}
const sizes = [...imgCache.values()].map((c) => c.size);
console.log(`✔ OG check: ${pages.size} pages, ${seen.size} own cards, all 1200×630, max ${Math.round(Math.max(...sizes) / 1024)} KB`);
