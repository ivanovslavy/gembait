#!/usr/bin/env node

/**
 * Sitemap Generator for gembait.com
 * ES module variant so it can import products.js directly.
 * Run: node generate-sitemap.mjs
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';
import { products } from './src/data/products.js';
import { pricingServices } from './src/data/pricing.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE_URL = 'https://gembait.com';
const LANGS = ['en', 'bg', 'es'];

const staticPages = [
  { path: '', changefreq: 'weekly', priority: '1.0' },
  { path: '/products', changefreq: 'monthly', priority: '0.9' },
  { path: '/pricing', changefreq: 'monthly', priority: '0.9' },
  { path: '/services', changefreq: 'monthly', priority: '0.8' },
  { path: '/blog', changefreq: 'weekly', priority: '0.8' },
  { path: '/about', changefreq: 'monthly', priority: '0.8' },
  { path: '/team', changefreq: 'monthly', priority: '0.7' },
  { path: '/careers', changefreq: 'weekly', priority: '0.7' },
  { path: '/contact', changefreq: 'monthly', priority: '0.7' },
  { path: '/privacy', changefreq: 'yearly', priority: '0.3' },
  { path: '/terms', changefreq: 'yearly', priority: '0.2' },
];

const postsPath = path.join(__dirname, 'content', 'blog', 'posts.json');
const blogPosts = fs.existsSync(postsPath)
  ? JSON.parse(fs.readFileSync(postsPath, 'utf-8'))
  : [];

// <lastmod>: date of the last git commit touching the files a page is built from
// (blog posts: their own lastUpdated/date). Falls back to today if git is unavailable.
const TODAY = new Date().toISOString().slice(0, 10);
const lastmodCache = new Map();
function gitDate(paths) {
  const key = paths.join('|');
  if (!lastmodCache.has(key)) {
    let d = '';
    try {
      d = execFileSync('git', ['-c', `safe.directory=${__dirname}`, 'log', '-1', '--format=%cs', '--', ...paths], { cwd: __dirname, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch { /* not a git checkout */ }
    lastmodCache.set(key, /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : TODAY);
  }
  return lastmodCache.get(key);
}
const COMMON = ['src/i18n', 'src/components', 'src/data/seoMeta.js', 'src/seo'];
const PAGE_FILE = {
  '': 'src/pages/Home.jsx', '/products': 'src/pages/Products.jsx', '/pricing': 'src/pages/Pricing.jsx',
  '/services': 'src/pages/Services.jsx', '/blog': 'src/pages/Blog.jsx', '/about': 'src/pages/About.jsx',
  '/team': 'src/pages/Team.jsx', '/careers': 'src/pages/Careers.jsx', '/contact': 'src/pages/Contact.jsx',
  '/privacy': 'src/pages/Privacy.jsx', '/terms': 'src/pages/Terms.jsx',
};

function bumpDown(priority) {
  const n = Math.max(0.1, parseFloat(priority) - 0.1);
  return n.toFixed(1);
}

function urlBlock(pathSuffix, changefreq, priority, langs = LANGS, lastmod = TODAY) {
  let xml = '';
  for (const lang of langs) {
    const loc = `${BASE_URL}/${lang}${pathSuffix}`;
    xml += '  <url>\n';
    xml += `    <loc>${loc}</loc>\n`;
    for (const altLang of langs) {
      xml += `    <xhtml:link rel="alternate" hreflang="${altLang}" href="${BASE_URL}/${altLang}${pathSuffix}"/>\n`;
    }
    if (langs.includes('en')) {
      xml += `    <xhtml:link rel="alternate" hreflang="x-default" href="${BASE_URL}/en${pathSuffix}"/>\n`;
    }
    xml += `    <lastmod>${lastmod}</lastmod>\n`;
    xml += `    <changefreq>${changefreq}</changefreq>\n`;
    xml += `    <priority>${lang === 'en' ? priority : bumpDown(priority)}</priority>\n`;
    xml += '  </url>\n';
  }
  return xml;
}

// Languages a blog post is actually translated into — mirrors src/seo/seo.js postLangs(); prerender.mjs
// only emits a page per language that has content. Without this the sitemap lists
// phantom /bg and /es URLs for English-only posts, which Search Console then reports
// as Soft 404 / duplicate (no prerendered page exists for them).
function postLangs(post) {
  const t = post.title;
  if (t && typeof t === 'object') {
    const langs = LANGS.filter((l) => t[l]);
    return langs.length ? langs : ['en'];
  }
  return ['en'];
}

let sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n';
sitemap += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n';
sitemap += '        xmlns:xhtml="http://www.w3.org/1999/xhtml">\n\n';

sitemap += '  <!-- Static pages -->\n';
for (const page of staticPages) {
  let lastmod = gitDate([PAGE_FILE[page.path], ...COMMON]);
  if (page.path === '/blog' && blogPosts.length) {
    const newest = blogPosts.map((p) => p.lastUpdated || p.date).filter(Boolean).sort().pop();
    if (newest && newest > lastmod) lastmod = newest;
  }
  sitemap += urlBlock(page.path, page.changefreq, page.priority, LANGS, lastmod);
}

sitemap += '\n  <!-- Product detail pages -->\n';
for (const product of [...products].sort((a, b) => a.order - b.order)) {
  sitemap += urlBlock(`/products/${product.slug}`, 'monthly', '0.9', LANGS,
    gitDate(['src/data/products.js', 'src/pages/ProductDetail.jsx', ...COMMON]));
}

for (const svc of [...pricingServices].sort((a, b) => a.order - b.order)) {
  sitemap += urlBlock(`/pricing/${svc.slug}`, 'monthly', '0.8', LANGS,
    gitDate(['src/data/pricing.js', 'src/pages/PricingDetail.jsx', ...COMMON]));
}

if (blogPosts.length > 0) {
  sitemap += '\n  <!-- Blog posts (only the languages each post is translated into) -->\n';
  for (const post of blogPosts) {
    sitemap += urlBlock(`/blog/${post.slug}`, 'monthly', '0.7', postLangs(post), post.lastUpdated || post.date || TODAY);
  }
}

sitemap += '\n</urlset>\n';

const outputPath = path.join(__dirname, 'public', 'sitemap.xml');
const distOutputPath = path.join(__dirname, 'dist', 'sitemap.xml');
fs.writeFileSync(outputPath, sitemap);

const urlCount = (sitemap.match(/<url>/g) || []).length;
const blogUrlCount = blogPosts.reduce((n, p) => n + postLangs(p).length, 0);
console.log(
  `Sitemap generated: ${outputPath} — ${urlCount} URLs ` +
    `(${staticPages.length} static × 3 + ${products.length} products × 3 + ${pricingServices.length} pricing × 3 + ${blogUrlCount} blog URLs across ${blogPosts.length} posts)`
);

if (fs.existsSync(path.join(__dirname, 'dist'))) {
  fs.writeFileSync(distOutputPath, sitemap);
  console.log(`Sitemap copied to: ${distOutputPath}`);
}
