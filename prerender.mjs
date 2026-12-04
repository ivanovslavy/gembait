#!/usr/bin/env node

/**
 * Build-time prerender for gembait.com (replaces prerender.cjs + prerender-pages.mjs).
 *
 * For every indexable URL it renders the real React app (SSR bundle built by
 * `vite build --ssr src/entry-server.jsx --outDir .ssr-build`) and writes
 * dist/<lang>/.../index.html with:
 *   - the page's <head> SEO tags from src/seo/seo.js (the same function the
 *     runtime SEOHead uses), each marked data-seo so main.jsx can drop them
 *     before React mounts — one canonical per rendered page;
 *   - the page's real text and <a href> links inside #root, so crawlers, AI
 *     bots and link previews see content without running JavaScript.
 *
 * dist/index.html (also Apache's ErrorDocument 404) becomes the noindex 404 page.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, 'dist');
const distIndexPath = path.join(distDir, 'index.html');
const shellPath = path.join(distDir, 'index.spa.html');
const ssrEntry = path.join(__dirname, '.ssr-build', 'entry-server.js');

if (!fs.existsSync(distIndexPath)) {
  console.error('prerender: dist/index.html not found — run vite build first.');
  process.exit(1);
}
if (!fs.existsSync(ssrEntry)) {
  console.error('prerender: .ssr-build/entry-server.js not found — run vite build --ssr first.');
  process.exit(1);
}

// Keep the pristine SPA shell so re-runs never read an already-prerendered file.
if (!fs.existsSync(shellPath)) fs.copyFileSync(distIndexPath, shellPath);
const shell = fs.readFileSync(shellPath, 'utf-8');

const SEO_RE = /<!--seo-->[\s\S]*?<!--\/seo-->/;
const ROOT_RE = /<div id="root"><\/div>/;
if (!SEO_RE.test(shell) || !ROOT_RE.test(shell)) {
  console.error('prerender: shell is missing the <!--seo-->…<!--/seo--> block or an empty #root.');
  process.exit(1);
}

const { render, allPaths, seoHeadHtml } = await import(pathToFileURL(ssrEntry).href);

const blogDir = path.join(__dirname, 'content', 'blog');
function readMarkdown(slug, lang) {
  for (const l of [lang, 'en']) {
    const f = path.join(blogDir, `${slug}.${l}.md`);
    if (fs.existsSync(f)) return fs.readFileSync(f, 'utf-8');
  }
  return null;
}

function page({ html, seo }) {
  return shell
    .replace(/<html lang="[^"]*"/, `<html lang="${seo.lang}"`)
    .replace(SEO_RE, () => `<!--seo-->\n${seoHeadHtml(seo)}\n    <!--/seo-->`)
    .replace(ROOT_RE, () => `<div id="root">${html}</div>`);
}

let written = 0;
let emptyBodies = 0;
for (const p of allPaths()) {
  const result = await render(p, { readMarkdown });
  if (!/<a\s[^>]*href=/.test(result.html) || result.html.length < 500) emptyBodies++;
  const out = path.join(distDir, p.replace(/^\//, ''), 'index.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, page(result));
  written++;
}

// Root shell = Apache ErrorDocument 404 → render the 404 page, noindex.
fs.writeFileSync(distIndexPath, page(await render('/en/404')));

console.log(`prerender: wrote ${written} pages (+ 404 shell)`);
if (emptyBodies) {
  console.error(`prerender: ${emptyBodies} page(s) rendered without content/links — failing the build.`);
  process.exit(1);
}
