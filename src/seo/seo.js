// Single source of truth for every page's <head> SEO tags.
//
// Used by BOTH:
//   - src/components/SEOHead.jsx (runtime, via react-helmet-async), and
//   - prerender.mjs (build time, through the SSR bundle) which writes the same
//     tags as static HTML into dist/<lang>/.../index.html.
// Because both sides call buildSeo(), the static HTML and the rendered DOM carry
// the SAME canonical/hreflang/og values. main.jsx removes the static copies
// (marked data-seo) before React mounts, so a rendered page has exactly ONE set.
//
// URL convention: no trailing slash anywhere (canonical, hreflang, og:url,
// sitemap, Apache 301 targets): https://gembait.com/en, /en/pricing/linux-devops.

import { products, getProductBySlug } from '../data/products.js';
import { pricingServices, getServiceBySlug } from '../data/pricing.js';
import { staticMeta } from '../data/seoMeta.js';
import posts from '../../content/blog/posts.json';
import { ogUrl, ogType as ogMimeType } from './ogPaths.js';

// FAQ sidecars written by the blog pipeline ({ articleSchema, faqSchema }). The FAQ
// is in English, so FAQPage is emitted only on the English article. articleSchema
// is not used: it duplicates the BlogPosting below with a non-canonical URL.
const schemaModules = import.meta.glob('/content/blog/*.schema.json', { eager: true });
function faqFor(slug) {
  const m = schemaModules[`/content/blog/${slug}.schema.json`];
  const data = m && (m.default || m);
  return data && data.faqSchema && data.faqSchema['@type'] === 'FAQPage' ? data.faqSchema : null;
}

export const BASE_URL = 'https://gembait.com';
export const LANGS = ['en', 'bg', 'es'];
export const LOCALE = { en: 'en_US', bg: 'bg_BG', es: 'es_ES' };
const BRAND = { en: 'GEMBA IT', bg: 'ГЕМБА IT', es: 'GEMBA IT' };
const EXCL_VAT = { en: 'excl. VAT', bg: 'без ДДС', es: 'IVA no incluido' };
const BLOG_SUFFIX = { en: 'GEMBA IT Blog', bg: 'Блог на ГЕМБА IT', es: 'Blog de GEMBA IT' };

// The one canonical company record (brand brief 2026-12-05). The full Organization
// with this @id lives in index.html; every product site references the same object.
export const ORG = { '@type': 'Organization', '@id': 'https://gembait.com/#organization', name: 'GEMBA IT', legalName: 'GEMBA EOOD', url: 'https://gembait.com', sameAs: ['https://www.linkedin.com/company/gembait', 'https://www.crunchbase.com/organization/gemba-it'] };

// Spaced spellings of the product names — JSON-LD only, the visible names stay as they are.
const PRODUCT_ALT_NAMES = {
  gembapay: 'Gemba Pay',
  gembaticket: 'Gemba Ticket',
  gembakitchen: 'Gemba Kitchen',
  gembapass: 'Gemba Pass',
  gembasites: 'Gemba Sites',
  gembablockchain: ['Gemba Blockchain', 'Gemba Chain'],
  educhain: 'Edu Chain',
  nftviewer: 'NFT Viewer',
};

// Static sections that have their own page + per-page OG image (og/<key>.png).
export const STATIC_KEYS = ['services', 'pricing', 'products', 'blog', 'about', 'team', 'careers', 'contact', 'privacy', 'terms'];

const CATEGORY_TO_SCHEMA = {
  web3: 'BusinessApplication',
  payments: 'BusinessApplication',
  nft: 'BusinessApplication',
  saas: 'BusinessApplication',
  education: 'EducationalApplication',
};

// Product offers: only where the price is a fact in the code. EduChain is free
// (its own site states Offer price 0 EUR). Other products have no public price,
// so no Offer is emitted rather than an invented one.
const PRODUCT_OFFERS = {
  educhain: { price: '0', priceCurrency: 'EUR', description: 'Free to use for schools, teachers and learners.' },
};

export function cap(str, max = 160) {
  if (!str) return '';
  const s = String(str).replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
}

// Languages a blog post is actually translated into (title object keys).
export function postLangs(post) {
  const t = post && post.title;
  if (t && typeof t === 'object') {
    const langs = LANGS.filter((l) => t[l]);
    return langs.length ? langs : ['en'];
  }
  return ['en'];
}


function pick(field, lang) {
  if (field == null) return '';
  if (typeof field === 'string') return field;
  return field[lang] || field.en || '';
}

/**
 * Parse a pathname into { lang, section, subSlug, subPath } and compute every
 * SEO value for it. `t` must be a translator fixed to `lang`.
 */
export function buildSeo(pathname, t) {
  const parts = String(pathname || '/').split('/').filter(Boolean);
  const lang = LANGS.includes(parts[0]) ? parts[0] : 'en';
  const section = parts[1] || 'home';
  const subSlug = parts[2] || null;
  const extra = parts.length > 3;
  const meta = staticMeta[lang] || staticMeta.en;
  const brand = BRAND[lang];

  let title;
  let description;
  let robots = 'index, follow';
  let ogType = 'website';
  let ogKind = 'home';
  let ogSlug = null;
  let ogImage = ogUrl(BASE_URL, lang, 'home', null);
  let subPath = '';
  let availableLangs = LANGS;
  let article = null;
  const jsonLd = [];

  const crumbs = (items) => ({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url })),
  });
  const homeCrumb = { name: t('nav.home', { defaultValue: 'Home' }), url: `${BASE_URL}/${lang}` };

  const notFound = () => {
    title = cap(`404 — ${brand}`, 60);
    description = cap(meta.home.desc, 160);
    robots = 'noindex, follow';
    subPath = '/404';
  };

  if (!LANGS.includes(parts[0]) && parts.length > 0) {
    notFound();
  } else if (extra) {
    notFound();
  } else if (section === 'products' && subSlug) {
    const product = getProductBySlug(subSlug);
    if (!product) {
      notFound();
    } else {
      subPath = `/products/${product.slug}`;
      const tagline = t(`products.${product.i18nKey}.tagline`, { defaultValue: '' });
      const cardDesc = t(`products.${product.i18nKey}.cardDescription`, { defaultValue: '' });
      title = cap(tagline ? `${product.name} — ${tagline}` : `${product.name} — ${brand}`, 70);
      description = cap(cardDesc || tagline || product.name, 160);
      ogKind = 'product';
      ogSlug = product.slug;
      ogImage = ogUrl(BASE_URL, lang, ogKind, ogSlug);
      const canonical = `${BASE_URL}/${lang}${subPath}`;
      const schemaType = CATEGORY_TO_SCHEMA[product.category] || 'BusinessApplication';
      const app = {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: product.name,
        url: canonical,
        description: cap(tagline || cardDesc || product.name, 300),
        applicationCategory: schemaType,
        operatingSystem: 'Web',
        inLanguage: lang,
        creator: ORG,
        publisher: ORG,
        image: ogImage,
      };
      if (PRODUCT_ALT_NAMES[product.slug]) app.alternateName = PRODUCT_ALT_NAMES[product.slug];
      if (PRODUCT_OFFERS[product.slug]) app.offers = { '@type': 'Offer', ...PRODUCT_OFFERS[product.slug] };
      jsonLd.push(app);
      jsonLd.push(crumbs([
        homeCrumb,
        { name: t('nav.products', { defaultValue: 'Products' }), url: `${BASE_URL}/${lang}/products` },
        { name: product.name, url: canonical },
      ]));
    }
  } else if (section === 'pricing' && subSlug) {
    const svc = getServiceBySlug(subSlug);
    if (!svc) {
      notFound();
    } else {
      subPath = `/pricing/${svc.slug}`;
      const svcTitle = t(`pricing.items.${svc.i18nKey}.title`, { defaultValue: svc.name });
      const svcCard = t(`pricing.items.${svc.i18nKey}.card`, { defaultValue: '' });
      const svcSummary = t(`pricing.items.${svc.i18nKey}.summary`, { defaultValue: '' });
      const svcPrice = t(`pricing.items.${svc.i18nKey}.price`, { defaultValue: `€${svc.basePrice}` });
      title = cap(`${svcTitle} — ${svcPrice} | ${brand}`, 70);
      description = cap(`${svcPrice} (${EXCL_VAT[lang]}). ${svcCard} ${svcSummary}`, 160);
      ogKind = 'pricing';
      ogSlug = svc.slug;
      ogImage = ogUrl(BASE_URL, lang, ogKind, ogSlug);
      const canonical = `${BASE_URL}/${lang}${subPath}`;
      jsonLd.push({
        '@context': 'https://schema.org',
        '@type': 'Service',
        name: svcTitle,
        url: canonical,
        description: cap(`${svcCard} ${svcSummary}`, 300),
        inLanguage: lang,
        provider: ORG,
        areaServed: 'EU',
        audience: { '@type': 'BusinessAudience' },
        offers: {
          '@type': 'Offer',
          price: String(svc.basePrice),
          priceCurrency: 'EUR',
          priceSpecification: {
            '@type': 'PriceSpecification',
            price: String(svc.basePrice),
            priceCurrency: 'EUR',
            valueAddedTaxIncluded: false,
          },
          description: 'Base price, excl. VAT (B2B) — full scope quoted per written offer.',
        },
      });
      jsonLd.push(crumbs([
        homeCrumb,
        { name: t('nav.pricing', { defaultValue: 'Pricing' }), url: `${BASE_URL}/${lang}/pricing` },
        { name: svcTitle, url: canonical },
      ]));
    }
  } else if (section === 'blog' && subSlug) {
    const post = posts.find((p) => p.slug === subSlug);
    if (!post || !postLangs(post).includes(lang)) {
      notFound();
    } else {
      subPath = `/blog/${post.slug}`;
      availableLangs = postLangs(post);
      const postTitle = pick(post.title, lang);
      const postExcerpt = pick(post.excerpt || post.summary, lang);
      title = `${postTitle} | ${BLOG_SUFFIX[lang]}`;
      description = cap(postExcerpt || postTitle, 160);
      ogType = 'article';
      ogKind = 'blog';
      ogSlug = post.slug;
      ogImage = ogUrl(BASE_URL, lang, ogKind, ogSlug);
      const canonical = `${BASE_URL}/${lang}${subPath}`;
      article = {
        published: post.date || '',
        modified: post.lastUpdated || post.date || '',
        author: post.author || 'GEMBA IT',
        tags: post.tags || [],
      };
      jsonLd.push({
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: postTitle,
        description: postExcerpt,
        author: { '@type': 'Organization', name: post.author || 'GEMBA IT', url: BASE_URL },
        datePublished: post.date,
        dateModified: post.lastUpdated || post.date,
        inLanguage: lang,
        image: ogImage,
        publisher: {
          ...ORG,
          logo: { '@type': 'ImageObject', url: `${BASE_URL}/apple-touch-icon.png` },
        },
        mainEntityOfPage: canonical,
        keywords: (post.tags || []).join(', '),
      });
      const faq = lang === 'en' ? faqFor(post.slug) : null;
      if (faq) jsonLd.push(faq);
      jsonLd.push(crumbs([
        homeCrumb,
        { name: t('nav.blog', { defaultValue: 'Blog' }), url: `${BASE_URL}/${lang}/blog` },
        { name: postTitle, url: canonical },
      ]));
    }
  } else if (section === 'home' || STATIC_KEYS.includes(section)) {
    if (subSlug) {
      notFound();
    } else {
      const key = section;
      subPath = key === 'home' ? '' : `/${key}`;
      title = cap(meta[key].title, 70);
      description = cap(meta[key].desc, 160);
      if (key !== 'home') { ogKind = 'static'; ogSlug = key; }
      ogImage = ogUrl(BASE_URL, lang, ogKind, ogSlug);
      const canonical = `${BASE_URL}/${lang}${subPath}`;
      if (key === 'products') {
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: meta.products.title,
          url: canonical,
          description: meta.products.desc,
          inLanguage: lang,
          hasPart: {
            '@type': 'ItemList',
            numberOfItems: products.length,
            itemListElement: [...products].sort((a, b) => a.order - b.order).map((p, i) => ({
              '@type': 'ListItem', position: i + 1, url: `${BASE_URL}/${lang}/products/${p.slug}`, name: p.name,
            })),
          },
        });
      } else if (key === 'pricing') {
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'OfferCatalog',
          name: meta.pricing.title,
          url: canonical,
          description: meta.pricing.desc,
          itemListElement: [...pricingServices].sort((a, b) => a.order - b.order).map((s) => ({
            '@type': 'Offer',
            url: `${BASE_URL}/${lang}/pricing/${s.slug}`,
            itemOffered: { '@type': 'Service', name: t(`pricing.items.${s.i18nKey}.title`, { defaultValue: s.name }) },
            price: String(s.basePrice),
            priceCurrency: 'EUR',
            priceSpecification: { '@type': 'PriceSpecification', price: String(s.basePrice), priceCurrency: 'EUR', valueAddedTaxIncluded: false },
          })),
        });
      } else if (key === 'blog') {
        const langPosts = posts.filter((p) => postLangs(p).includes(lang));
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'Blog',
          name: meta.blog.title,
          url: canonical,
          description: meta.blog.desc,
          inLanguage: lang,
          publisher: ORG,
          blogPost: [...langPosts].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 10).map((p) => ({
            '@type': 'BlogPosting',
            headline: pick(p.title, lang),
            url: `${BASE_URL}/${lang}/blog/${p.slug}`,
            datePublished: p.date,
          })),
        });
      }
      if (key !== 'home') {
        jsonLd.push(crumbs([homeCrumb, { name: meta[key].title.split(' — ')[0], url: canonical }]));
      }
    }
  } else {
    notFound();
  }

  const canonical = robots.startsWith('noindex') ? null : `${BASE_URL}/${lang}${subPath}`;
  const alternates = canonical
    ? [
        ...availableLangs.map((l) => ({ hreflang: l, href: `${BASE_URL}/${l}${subPath}` })),
        { hreflang: 'x-default', href: `${BASE_URL}/${availableLangs.includes('en') ? 'en' : availableLangs[0]}${subPath}` },
      ]
    : [];

  return {
    lang,
    title,
    description,
    robots,
    canonical,
    alternates,
    ogType,
    ogImage,
    ogImageType: ogMimeType(ogKind),
    ogImageAlt: title,
    locale: LOCALE[lang],
    localeAlternates: availableLangs.filter((l) => l !== lang).map((l) => LOCALE[l]),
    article,
    jsonLd,
  };
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// JSON inside <script> must not be able to close the tag.
export function jsonLdString(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/** Static HTML for the build-time prerender. Every tag carries data-seo so the
 *  client can drop it before React/Helmet renders the live copy. */
export function seoHeadHtml(seo, extraJsonLd = []) {
  const L = [];
  const tag = (s) => L.push(`    ${s.replace(/^<(\w+)/, '<$1 data-seo')}`);
  tag(`<title>${esc(seo.title)}</title>`);
  tag(`<meta name="description" content="${esc(seo.description)}" />`);
  tag(`<meta name="robots" content="${esc(seo.robots)}" />`);
  if (seo.canonical) tag(`<link rel="canonical" href="${esc(seo.canonical)}" />`);
  for (const a of seo.alternates) tag(`<link rel="alternate" hreflang="${a.hreflang}" href="${esc(a.href)}" />`);
  tag(`<meta property="og:type" content="${seo.ogType}" />`);
  tag(`<meta property="og:site_name" content="GEMBA IT" />`);
  tag(`<meta property="og:title" content="${esc(seo.title)}" />`);
  tag(`<meta property="og:description" content="${esc(seo.description)}" />`);
  if (seo.canonical) tag(`<meta property="og:url" content="${esc(seo.canonical)}" />`);
  tag(`<meta property="og:locale" content="${seo.locale}" />`);
  for (const l of seo.localeAlternates) tag(`<meta property="og:locale:alternate" content="${l}" />`);
  tag(`<meta property="og:image" content="${esc(seo.ogImage)}" />`);
  tag(`<meta property="og:image:type" content="${seo.ogImageType}" />`);
  tag(`<meta property="og:image:width" content="1200" />`);
  tag(`<meta property="og:image:height" content="630" />`);
  tag(`<meta property="og:image:alt" content="${esc(seo.ogImageAlt)}" />`);
  if (seo.article) {
    tag(`<meta property="article:published_time" content="${esc(seo.article.published)}" />`);
    tag(`<meta property="article:modified_time" content="${esc(seo.article.modified)}" />`);
    tag(`<meta property="article:author" content="${esc(seo.article.author)}" />`);
    for (const t of seo.article.tags) tag(`<meta property="article:tag" content="${esc(t)}" />`);
  }
  tag(`<meta name="twitter:card" content="summary_large_image" />`);
  tag(`<meta name="twitter:title" content="${esc(seo.title)}" />`);
  tag(`<meta name="twitter:description" content="${esc(seo.description)}" />`);
  tag(`<meta name="twitter:image" content="${esc(seo.ogImage)}" />`);
  for (const d of [...seo.jsonLd, ...extraJsonLd]) tag(`<script type="application/ld+json">${jsonLdString(d)}</script>`);
  return L.join('\n');
}
