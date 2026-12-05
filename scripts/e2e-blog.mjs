#!/usr/bin/env node
/**
 * E2E test of the blog against the LIVE site (or E2E_BASE), node + fetch only.
 *
 *   npm run test:e2e                      # https://gembait.com
 *   E2E_BASE=https://gembait.com node scripts/e2e-blog.mjs
 *   E2E_ONLY=slug1,slug2 npm run test:e2e # limit the article set
 *
 * For /<lang>/blog on en, bg, es and for every post in posts.json on every
 * language it exists in (or the E2E_ONLY set):
 *   - HTTP 200;
 *   - exactly one <h1> (new-method posts; old Web3 posts still carry an H1 in the body), meta description, canonical = the page URL,
 *     hreflang alternates for every language of the post + x-default;
 *   - JSON-LD: valid JSON, a BlogPosting with headline, datePublished,
 *     dateModified, image, mainEntityOfPage, publisher @id = GEMBA IT;
 *   - images in the article: ≥ 2 for posts written/rewritten with the new
 *     method (posts.json "method"), ≥ 1 otherwise; every <img> loads (200, image/*);
 *     each image has a non-empty alt;
 *   - the URL is in sitemap.xml;
 *   - the share card (og:image) exists (200, image/*).
 * Exit 1 on any failure, with the list of failures.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.E2E_BASE || 'https://gembait.com').replace(/\/$/, '');
const ORG_ID = 'https://gembait.com/#organization';
const LANGS = ['en', 'bg', 'es'];
const UA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) gembait-e2e/1.0' };

const posts = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'blog', 'posts.json'), 'utf8'));
const only = (process.env.E2E_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
const selected = only.length ? posts.filter((p) => only.includes(p.slug)) : posts;
const langsOf = (p) => (p.title && typeof p.title === 'object' ? LANGS.filter((l) => p.title[l]) : ['en']);

const failures = [];
let checks = 0;
const ok = (cond, where, msg) => { checks++; if (!cond) failures.push(`${where}: ${msg}`); return cond; };

async function get(url, asText = true) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: UA, redirect: 'manual' });
      return { status: r.status, type: r.headers.get('content-type') || '', body: asText ? await r.text() : (await r.arrayBuffer(), '') };
    } catch (e) {
      if (i === 2) return { status: 0, type: '', body: '', error: e.message };
    }
  }
}
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`, 'i')); return m ? m[1] : null; };
const decode = (s) => (s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const imgCache = new Map();
async function imageOk(src) {
  const url = new URL(decode(src), BASE).href;
  if (!imgCache.has(url)) {
    const r = await get(url, false);
    imgCache.set(url, r.status === 200 && r.type.startsWith('image/'));
  }
  return imgCache.get(url);
}

function headChecks(html, where, url, langs, strictH1 = true) {
  const h1 = (html.match(/<h1[\s>]/gi) || []).length;
  ok(strictH1 ? h1 === 1 : h1 >= 1, where, `${h1} <h1>, expected ${strictH1 ? 'exactly 1' : '≥ 1'}`);
  const desc = html.match(/<meta[^>]+name="description"[^>]*>/i);
  ok(desc && (attr(desc[0], 'content') || '').length >= 50, where, 'meta description missing or < 50 chars');
  const canon = html.match(/<link[^>]+rel="canonical"[^>]*>/i);
  ok(canon && attr(canon[0], 'href') === url, where, `canonical ≠ ${url} (got ${canon ? attr(canon[0], 'href') : 'none'})`);
  const alts = [...html.matchAll(/<link[^>]+rel="alternate"[^>]+hreflang="([^"]+)"[^>]*>/gi)].map((m) => m[1]);
  for (const l of langs) ok(alts.includes(l), where, `hreflang ${l} missing`);
  ok(alts.includes('x-default'), where, 'hreflang x-default missing');
}

async function checkPost(post, lang, sitemap) {
  const url = `${BASE}/${lang}/blog/${post.slug}`;
  const where = `/${lang}/blog/${post.slug}`;
  const r = await get(url);
  if (!ok(r.status === 200, where, `HTTP ${r.status}${r.error ? ' ' + r.error : ''}`)) return;
  const html = r.body;
  headChecks(html, where, url, langsOf(post), Boolean(post.method));

  // JSON-LD
  const blocks = [...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  let bp = null;
  for (const b of blocks) {
    let j; try { j = JSON.parse(b); } catch { ok(false, where, 'JSON-LD block is not valid JSON'); continue; }
    for (const n of [].concat(j['@graph'] || j)) if (n && n['@type'] === 'BlogPosting') bp = n;
  }
  if (ok(bp, where, 'no BlogPosting JSON-LD')) {
    for (const k of ['headline', 'datePublished', 'dateModified', 'image', 'mainEntityOfPage']) ok(bp[k], where, `BlogPosting.${k} missing`);
    ok(bp.publisher && bp.publisher['@id'] === ORG_ID, where, `BlogPosting.publisher @id ≠ ${ORG_ID}`);
    ok(bp.inLanguage === lang, where, `BlogPosting.inLanguage ≠ ${lang}`);
  }

  // Images inside the article (hero + inline)
  const article = (html.match(/<article[\s\S]*?<\/article>/i) || [''])[0];
  const imgs = [...article.matchAll(/<img\s[^>]*>/gi)].map((m) => m[0]);
  const min = post.method ? 2 : 1;
  ok(imgs.length >= min, where, `${imgs.length} image(s) in the article, expected ≥ ${min}`);
  for (const tag of imgs) {
    const src = attr(tag, 'src');
    ok((attr(tag, 'alt') || '').trim().length > 5, where, `image without a meaningful alt: ${src}`);
    ok(src && (await imageOk(src)), where, `image does not load: ${src}`);
  }
  if (post.method && post.kw && post.kw[lang]) {
    const heroAlt = decode(attr(imgs[0] || '', 'alt') || '').toLowerCase();
    // Every word of the keyword (its first 5 letters, so natural inflection passes) must be in the alt.
    const stems = post.kw[lang].toLowerCase().split(/[\s,]+/).filter((w) => w.length > 2).map((w) => w.slice(0, 5));
    const missing = stems.filter((s) => !heroAlt.includes(s));
    ok(!missing.length, where, `hero alt lacks keyword part(s) ${missing.join(", ")} of "${post.kw[lang]}"`);
  }

  ok(sitemap.includes(`<loc>${url}</loc>`), where, 'not in sitemap.xml');

  const og = html.match(/<meta[^>]+property="og:image"[^>]*>/i);
  if (ok(og, where, 'og:image missing')) ok(await imageOk(attr(og[0], 'content')), where, `share card does not load: ${attr(og[0], 'content')}`);
}

const sm = await get(`${BASE}/sitemap.xml`);
ok(sm.status === 200, '/sitemap.xml', `HTTP ${sm.status}`);
const sitemap = sm.body || '';

for (const lang of LANGS) {
  const url = `${BASE}/${lang}/blog`;
  const r = await get(url);
  if (ok(r.status === 200, `/${lang}/blog`, `HTTP ${r.status}`)) {
    headChecks(r.body, `/${lang}/blog`, url, LANGS);
    ok(sitemap.includes(`<loc>${url}</loc>`), `/${lang}/blog`, 'not in sitemap.xml');
  }
}
let pages = 0;
for (const post of selected) for (const lang of langsOf(post)) { await checkPost(post, lang, sitemap); pages++; }

console.log(`e2e-blog: ${BASE} · ${pages} article pages + 3 blog indexes · ${checks} checks · ${failures.length} failure(s)`);
if (failures.length) {
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log('e2e-blog: OK');
