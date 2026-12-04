// Build-time render entry (vite build --ssr). Used only by prerender.mjs to
// write real HTML (text + links) into every dist/<lang>/.../index.html so the
// pages are readable without JavaScript. Never shipped to the browser.
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { ThemeProvider } from './components/ThemeContext';
import i18n from './i18n/i18n';
import App from './App';
import { SsrDataContext } from './ssrData';
import { buildSeo, seoHeadHtml, LANGS, STATIC_KEYS, postLangs } from './seo/seo';
import { products } from './data/products';
import { pricingServices } from './data/pricing';
import posts from '../content/blog/posts.json';

export { posts, postLangs, seoHeadHtml };

/** Every indexable URL path (no trailing slash). */
export function allPaths() {
  const out = [];
  for (const lang of LANGS) {
    out.push(`/${lang}`);
    for (const k of STATIC_KEYS) out.push(`/${lang}/${k}`);
    for (const p of products) out.push(`/${lang}/products/${p.slug}`);
    for (const s of pricingServices) out.push(`/${lang}/pricing/${s.slug}`);
  }
  for (const post of posts) {
    for (const lang of postLangs(post)) out.push(`/${lang}/blog/${post.slug}`);
  }
  return out;
}

// readMarkdown(slug, lang) → string|null is supplied by prerender.mjs (fs read),
// so the markdown is not bundled twice.
export async function render(pathname, { readMarkdown } = {}) {
  const parts = pathname.split('/').filter(Boolean);
  const lang = LANGS.includes(parts[0]) ? parts[0] : 'en';
  await i18n.changeLanguage(lang);

  let blogMarkdown = null;
  if (parts[1] === 'blog' && parts[2]) {
    blogMarkdown = readMarkdown ? readMarkdown(parts[2], lang) : null;
  }

  const html = renderToString(
    <HelmetProvider>
      <StaticRouter location={pathname}>
        <ThemeProvider>
          <SsrDataContext.Provider value={{ blogMarkdown }}>
            <App withSeo={false} />
          </SsrDataContext.Provider>
        </ThemeProvider>
      </StaticRouter>
    </HelmetProvider>
  );
  const seo = buildSeo(pathname, i18n.getFixedT(lang));
  return { html, seo };
}
