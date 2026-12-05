#!/usr/bin/env node

/**
 * Share-card (og:image) generator for gembait.com — ONE card per page per language.
 *
 *   node scripts/generate-og-images.mjs [--out dist/og]   → every card (run by `postbuild`)
 *   node scripts/generate-og-images.mjs --icon            → also public/apple-touch-icon.png
 *
 * Paths come from src/seo/ogPaths.js (the same module seo.js uses for the
 * <meta property="og:image"> URL), so page and file cannot drift apart.
 *
 *   og/<lang>/home.png, og/<lang>/<section>.png       static pages
 *   og/<lang>/products/<slug>.png                     product pages
 *   og/<lang>/pricing/<slug>.png                      pricing pages (price · excl. VAT)
 *   og/<lang>/blog/<slug>.jpg                         articles: the article's own hero photo,
 *                                                     darkened, + exact title (no new AI images)
 *
 * Light on purpose — WhatsApp shows a large preview only for small images:
 * flat background + palette PNG (static), mozjpeg JPEG (blog), every card < 100 KB.
 * Any failure exits non-zero, so the build (and the weekly blog run) fails loudly.
 * scripts/check-og.mjs then verifies every built page against its card.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { products } from '../src/data/products.js';
import { pricingServices } from '../src/data/pricing.js';
import { staticMeta } from '../src/data/seoMeta.js';
import { ogFile } from '../src/seo/ogPaths.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LANGS = ['en', 'bg', 'es'];
const STATIC_KEYS = ['services', 'pricing', 'products', 'blog', 'about', 'team', 'careers', 'contact', 'privacy', 'terms'];
const EXCL_VAT = { en: 'excl. VAT', bg: 'без ДДС', es: 'IVA no incluido' };
const BRAND = { en: 'GEMBA IT', bg: 'ГЕМБА IT', es: 'GEMBA IT' };
const BLOG_LABEL = { en: 'BLOG', bg: 'БЛОГ', es: 'BLOG' };
const MAX_BYTES = 100_000;

const BG = '#0a0e1a';
const PANEL = '#121829';
const TEXT_PRIMARY = '#e8e9ed';
const TEXT_SECONDARY = '#9ba1b4';
const TEXT_TERTIARY = '#6b7180';
const BRAND_A = '#4F46E5';
const BRAND_B = '#06B6D4';
const FONT = "Inter, 'DejaVu Sans', sans-serif";
const STATUS_FILL = { live: '#059669', testnet: '#D97706', 'developer-preview': '#D97706', 'in-progress': '#7C3AED', 'in-development': '#6B7280' };

const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--out');
const OUT = path.resolve(ROOT, outIdx !== -1 ? argv[outIdx + 1] : 'dist/og');
const i18n = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'i18n', `${l}.json`), 'utf-8'))]));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const pick = (f, l) => (f == null ? '' : typeof f === 'string' ? f : f[l] || f.en || '');

// Rough Inter advance widths (em) — generous so text never runs off the card.
function textWidth(s, size, bold) {
  let w = 0;
  for (const ch of String(s)) {
    if (ch === ' ') w += 0.28;
    else if (/[iljI.,:;'!|ftr]/.test(ch)) w += 0.32;
    else if (/[mwMWШЩЖМЮшщжмю@%—]/.test(ch)) w += 0.88;
    else if (/[A-ZА-Я0-9€]/.test(ch)) w += 0.68;
    else w += 0.56;
  }
  return w * size * (bold ? 1.06 : 1);
}

// Greedy wrap by pixel width. Returns null if it does not fit in maxLines.
function wrapPx(str, size, bold, maxW, maxLines) {
  const words = String(str).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && textWidth(next, size, bold) > maxW) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines || lines.some((l) => textWidth(l, size, bold) > maxW)) return null;
  return lines;
}

// Fit a headline: biggest size in [max..min] that fits maxLines.
function fitTitle(str, maxW, maxLines, sizes) {
  for (const s of sizes) {
    const lines = wrapPx(str, s, true, maxW, maxLines);
    if (lines) return { lines, size: s };
  }
  // last resort: smallest size, cut on a word boundary with an ellipsis
  const s = sizes[sizes.length - 1];
  return { lines: clampLines(str, s, true, maxW, maxLines), size: s };
}

function clampLines(str, size, bold, maxW, maxLines) {
  const words = String(str).replace(/\s+/g, ' ').trim().split(' ');
  for (let n = words.length - 1; n > 0; n--) {
    const lines = wrapPx(`${words.slice(0, n).join(' ').replace(/[,;:.—-]+$/, '')}…`, size, bold, maxW, maxLines);
    if (lines) return lines;
  }
  return [String(str).slice(0, 20) + '…'];
}

// Description: whole text if it fits; else its first sentence(s); else word-clamped.
function fitDesc(str, size, maxW, maxLines) {
  const s = String(str || '').replace(/\s+/g, ' ').trim();
  if (!s) return [];
  const full = wrapPx(s, size, false, maxW, maxLines);
  if (full) return full;
  // split only where a sentence really ends (punctuation + space), so 'gembait.com' stays whole
  const sentences = s.split(/(?<=[.!?])\s+/);
  let acc = '';
  let best = null;
  for (const sen of sentences) {
    const cand = `${acc}${sen}`.trim();
    const lines = wrapPx(cand, size, false, maxW, maxLines);
    if (!lines) break;
    best = lines;
    acc = cand + ' ';
  }
  return best || clampLines(s, size, false, maxW, maxLines);
}

function brandMark(x, y, size) {
  const k = size / 512;
  return `<g transform="translate(${x},${y}) scale(${k})">
    <defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${BRAND_A}"/><stop offset="100%" stop-color="${BRAND_B}"/></linearGradient></defs>
    <circle cx="256" cy="256" r="170" fill="none" stroke="url(#g)" stroke-width="22"/>
    <path d="M256 130 A126 126 0 1 0 382 256 L300 256" fill="none" stroke="url(#g)" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="256" cy="130" r="15" fill="${BRAND_A}"/><circle cx="382" cy="256" r="15" fill="${BRAND_B}"/>
  </g>`;
}

/** One layout for every card. photo=true → dark overlay drawn over the article's hero photo. */
function cardSvg({ label, title, desc, badge, url, date, photo = false }) {
  const W = 1024; // text column width (x 88 → 1112)
  const t = fitTitle(title, W, photo ? 3 : 2, photo ? [64, 58, 52, 46] : [76, 68, 60, 54, 48]);
  const lineH = Math.round(t.size * 1.14);
  const titleTop = photo ? 250 : 270;
  const descTop = titleTop + (t.lines.length - 1) * lineH + 62;
  // as many description lines as the space under the title allows (badge/date stay clear)
  const nT = t.lines.length;
  const maxDesc = nT === 1 ? 3 : nT === 2 ? (photo ? 3 : 2) : (photo ? 2 : 1);
  const descLines = desc ? fitDesc(desc, 29, W, maxDesc) : [];
  const badgeW = badge ? Math.ceil(textWidth(badge.label, 20, true) * 1.08) + 32 : 0;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  ${photo
    ? `<rect width="1200" height="630" fill="${BG}" fill-opacity="0.74"/>`
    : `<rect width="1200" height="630" fill="${BG}"/>
  <rect x="40" y="40" width="1120" height="550" rx="24" fill="${PANEL}" stroke="#2a3045" stroke-width="1"/>`}
  ${brandMark(64, 62, 76)}
  <text x="158" y="110" font-family="${FONT}" font-weight="600" font-size="27" fill="${TEXT_SECONDARY}" letter-spacing="3">${esc(label)}</text>
  <rect x="158" y="124" width="60" height="3" fill="${BRAND_A}"/>
  <g font-family="${FONT}" font-weight="700" font-size="${t.size}" fill="${TEXT_PRIMARY}">
    ${t.lines.map((l, i) => `<text x="88" y="${titleTop + i * lineH}">${esc(l)}</text>`).join('\n    ')}
  </g>
  <g font-family="${FONT}" font-size="29" fill="${photo ? '#c9ccd6' : TEXT_SECONDARY}">
    ${descLines.map((l, i) => `<text x="88" y="${descTop + i * 40}">${esc(l)}</text>`).join('\n    ')}
  </g>
  ${badge ? `<g transform="translate(88,486)"><rect width="${badgeW}" height="44" rx="10" fill="${badge.fill}" fill-opacity="0.18" stroke="${badge.fill}" stroke-width="1.5"/>
    <text x="16" y="29" font-family="${FONT}" font-size="20" font-weight="700" fill="${badge.text || badge.fill}" letter-spacing="1.2">${esc(badge.label)}</text></g>` : ''}
  <g font-family="${FONT}" font-size="22" fill="${photo ? '#aab0be' : TEXT_TERTIARY}">
    ${date ? `<text x="88" y="556">${esc(date)}</text>` : ''}
    <text x="1112" y="556" text-anchor="end">${esc(url)}</text>
  </g>
</svg>`;
}

async function writePng(rel, svg) {
  const file = path.join(OUT, rel.replace(/^og\//, ''));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const buf = await sharp(Buffer.from(svg)).png({ palette: true, colours: 128, compressionLevel: 9, effort: 10 }).toBuffer();
  if (buf.length > MAX_BYTES) throw new Error(`${rel}: ${buf.length} bytes > ${MAX_BYTES}`);
  fs.writeFileSync(file, buf);
  return buf.length;
}

async function writeJpeg(rel, svg, heroPath) {
  const file = path.join(OUT, rel.replace(/^og\//, ''));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const base = heroPath
    ? sharp(heroPath).resize(1200, 630, { fit: 'cover', position: 'attention' }).blur(1.2)
    : sharp({ create: { width: 1200, height: 630, channels: 3, background: BG } });
  const layered = await base.composite([{ input: Buffer.from(svg) }]).png().toBuffer();
  for (const q of [78, 72, 66, 60]) {
    const buf = await sharp(layered).jpeg({ quality: q, mozjpeg: true }).toBuffer();
    if (buf.length <= MAX_BYTES * 0.95) { fs.writeFileSync(file, buf); return buf.length; }
  }
  throw new Error(`${rel}: JPEG stays over ${MAX_BYTES} bytes even at q60`);
}

function jobs() {
  const out = [];
  for (const lang of LANGS) {
    const sm = staticMeta[lang];
    const tr = i18n[lang];
    const head = (s) => String(s).split(' — ')[0];
    // Home: headline = the part after the brand ("Technology That Works").
    const homeTitle = String(sm.home.title).split(' — ').slice(1).join(' — ') || sm.home.title;
    out.push({ rel: ogFile(lang, 'home'), svg: cardSvg({ label: BRAND[lang], title: homeTitle, desc: sm.home.desc, url: `gembait.com/${lang}` }) });
    for (const key of STATIC_KEYS) {
      out.push({ rel: ogFile(lang, 'static', key), svg: cardSvg({ label: BRAND[lang], title: head(sm[key].title), desc: sm[key].desc, url: `gembait.com/${lang}/${key}` }) });
    }
    for (const p of products) {
      const tagline = get(tr, `products.${p.i18nKey}.tagline`) || get(i18n.en, `products.${p.i18nKey}.tagline`) || '';
      const st = get(tr, `products.status.${p.status}`) || p.status;
      out.push({
        rel: ogFile(lang, 'product', p.slug),
        svg: cardSvg({ label: BRAND[lang], title: p.name, desc: tagline, url: `gembait.com/${lang}/products/${p.slug}`,
          badge: { label: String(st).toUpperCase(), fill: STATUS_FILL[p.status] || '#6B7280' } }),
      });
    }
    for (const svc of pricingServices) {
      const it = get(tr, `pricing.items.${svc.i18nKey}`) || {};
      const price = it.price || `€${svc.basePrice}`;
      out.push({
        rel: ogFile(lang, 'pricing', svc.slug),
        svg: cardSvg({ label: BRAND[lang], title: it.title || svc.name, desc: it.card || '', url: `gembait.com/${lang}/pricing/${svc.slug}`,
          badge: { label: `${price} · ${EXCL_VAT[lang]}`, fill: '#6366F1', text: '#c7c9ff' } }),
      });
    }
  }
  // Blog: one JPEG per article per translated language, on the article's own hero photo.
  const posts = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'blog', 'posts.json'), 'utf-8'));
  for (const post of posts) {
    if (!post.slug) continue;
    const langs = post.title && typeof post.title === 'object' ? LANGS.filter((l) => post.title[l]) : ['en'];
    let hero = post.hero ? path.join(ROOT, 'public', post.hero.replace(/^\//, '')) : null;
    if (hero && !fs.existsSync(hero)) {
      console.warn(`og: hero ${post.hero} for ${post.slug} not found — flat card`);
      hero = null;
    }
    for (const lang of langs) {
      out.push({
        rel: ogFile(lang, 'blog', post.slug),
        hero,
        svg: cardSvg({ label: `${BRAND[lang]} · ${BLOG_LABEL[lang]}`, title: pick(post.title, lang) || post.slug,
          desc: pick(post.excerpt || post.summary, lang), date: post.date, url: `gembait.com/${lang}/blog/${post.slug}`, photo: true }),
      });
    }
  }
  return out;
}

async function main() {
  const list = jobs();
  let total = 0;
  let max = 0;
  const queue = [...list];
  const worker = async () => {
    for (let j = queue.shift(); j; j = queue.shift()) {
      const n = j.rel.endsWith('.jpg') ? await writeJpeg(j.rel, j.svg, j.hero) : await writePng(j.rel, j.svg);
      total += n;
      max = Math.max(max, n);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log(`OG cards: ${list.length} → ${OUT} (avg ${Math.round(total / list.length / 1024)} KB, max ${Math.round(max / 1024)} KB)`);

  if (argv.includes('--icon')) {
    const fav = fs.readFileSync(path.join(ROOT, 'public', 'favicon.svg'));
    const icon = await sharp(fav, { density: 300 }).resize(148, 148).png().toBuffer();
    await sharp({ create: { width: 180, height: 180, channels: 4, background: '#ffffff' } })
      .composite([{ input: icon, gravity: 'center' }]).png().toFile(path.join(ROOT, 'public', 'apple-touch-icon.png'));
    console.log('apple-touch-icon.png written');
  }
}

main().catch((err) => {
  console.error('OG card generation FAILED:', err && err.stack ? err.stack : err);
  process.exit(1);
});
