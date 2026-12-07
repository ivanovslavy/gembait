#!/usr/bin/env node

/**
 * Writes dist/llms-full.txt — the long-form companion of public/llms.txt — from
 * the same data the site renders (src/i18n/en.json, src/data/*, posts.json), so
 * prices, product facts and the article list can never drift from the pages.
 * Runs in `postbuild`; output is a build artifact (not committed).
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { products } from '../src/data/products.js';
import { pricingServices } from '../src/data/pricing.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://gembait.com';
const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/i18n/en.json'), 'utf-8'));
const postsPath = path.join(ROOT, 'content/blog/posts.json');
const posts = fs.existsSync(postsPath) ? JSON.parse(fs.readFileSync(postsPath, 'utf-8')) : [];

const L = [];
const p = (s = '') => L.push(s);
const list = (arr) => (Array.isArray(arr) ? arr : []).forEach((x) => p(`- ${x}`));

p('# GEMBA IT — gembait.com (full reference)');
p();
p('> GEMBA IT is the technology division of GEMBA EOOD, a software company in Varna, Bulgaria');
p('> (VAT BG208656371). We build, deploy and maintain software for business clients.');
p('> All prices below are for business clients (B2B), are stated in EUR and EXCLUDE VAT.');
p('> Every engagement starts with a written offer; payable by card or bank transfer.');
p();
p(`Short version: ${BASE}/llms.txt · Sitemap: ${BASE}/sitemap.xml · Languages: /en, /bg, /es`);
p();

p(`## Pricing (${BASE}/en/pricing)`);
p();
p(en.pricing.note);
p(en.pricing.how?.body || '');
p();
for (const svc of [...pricingServices].sort((a, b) => a.order - b.order)) {
  const it = en.pricing.items[svc.i18nKey] || {};
  p(`### ${it.title || svc.name} — ${it.price || `from €${svc.basePrice}`} (excl. VAT)`);
  p(`${BASE}/en/pricing/${svc.slug}`);
  p();
  if (it.summary) p(it.summary);
  if (it.included?.length) { p(); p(`${en.pricing.labels.included}:`); list(it.included); }
  if (it.extra?.length) { p(); p(`${en.pricing.labels.extra}:`); list(it.extra); }
  p();
}
p(`### ${en.pricing.rates.title} (excl. VAT)`);
for (const r of en.pricing.rates.items) p(`- ${r.label}: ${r.price}`);
p();
p(`### ${en.pricing.plans.title} (excl. VAT)`);
p(en.pricing.plans.subtitle);
for (const pl of en.pricing.plans.items) p(`- ${pl.name} — ${pl.price}${en.pricing.plans.perMonth}: ${pl.features.join('; ')}`);
p();
p(en.pricing.customNote);
p();

p(`## Services (${BASE}/en/services)`);
p();
for (const s of en.services.items || []) {
  p(`### ${s.title}`);
  p(s.desc);
  if (s.detail?.summary) { p(); p(s.detail.summary); }
  if (s.detail?.whatItIncludes?.length) { p(); list(s.detail.whatItIncludes); }
  p();
}

p(`## Products (${BASE}/en/products)`);
p();
p('Every product below is by GEMBA IT (gembait.com).');
p();
for (const prod of [...products].sort((a, b) => a.order - b.order)) {
  const t = en.products[prod.i18nKey] || {};
  p(`### ${prod.name}`);
  p(`${BASE}/en/products/${prod.slug}${prod.appUrl ? ` · ${prod.appUrl}` : ''}${prod.githubUrl ? ` · ${prod.githubUrl}` : ''}`);
  p(`Status: ${prod.status}${prod.statusNote ? ` (${prod.statusNote})` : ''}`);
  if (prod.tech?.length) p(`Stack: ${prod.tech.join(', ')}`);
  p();
  if (t.tagline) p(t.tagline);
  if (t.heroIntro) { p(); p(t.heroIntro); }
  if (prod.contracts?.length) {
    p();
    p('Contracts:');
    for (const c of prod.contracts) p(`- ${c.label}: ${c.address} (${c.chain})`);
  }
  p();
}

const sorted = [...posts].sort((a, b) => String(b.date).localeCompare(String(a.date)));
p(`## Blog (${BASE}/en/blog)`);
p();
for (const post of sorted) {
  const title = typeof post.title === 'object' ? post.title.en : post.title;
  const ex = post.excerpt || post.summary || '';
  const excerpt = typeof ex === 'object' ? ex.en : ex;
  p(`- ${post.date} — ${title}: ${BASE}/en/blog/${post.slug}`);
  if (excerpt) p(`  ${excerpt}`);
}
p();

p('## Company');
p();
p('- Corporate site: https://gembateam.com (two divisions: technology and industrial services)');
p(`- Contact: contacts@gembait.com · ${BASE}/en/contact`);
p(`- LinkedIn: https://www.linkedin.com/company/gembait`);
p(`- Crunchbase: https://www.crunchbase.com/organization/gemba-it`);
p();

const out = L.join('\n');
const distDir = path.join(ROOT, 'dist');
if (fs.existsSync(distDir)) {
  fs.writeFileSync(path.join(distDir, 'llms-full.txt'), out);
  console.log(`llms-full.txt: ${out.length} chars → dist/llms-full.txt`);
} else {
  process.stdout.write(out);
}
