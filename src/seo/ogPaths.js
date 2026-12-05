// Share-card (og:image) paths — ONE place, imported by src/seo/seo.js (head tags)
// and scripts/generate-og-images.mjs (writes the files at build time), so the
// URL in the page and the file on disk can never drift apart.
// Every page has its OWN card in its OWN language. Bump OG_VERSION whenever the
// design changes, so chat apps (WhatsApp, Telegram, Slack…) refetch the preview.
// scripts/check-og.mjs fails the build if a page's card is missing, shared,
// over 100 KB or not 1200×630.

export const OG_VERSION = 2;

// kind: 'home' | 'static' | 'product' | 'pricing' | 'blog'
export function ogFile(lang, kind, slug) {
  switch (kind) {
    case 'home': return `og/${lang}/home.png`;
    case 'static': return `og/${lang}/${slug}.png`;
    case 'product': return `og/${lang}/products/${slug}.png`;
    case 'pricing': return `og/${lang}/pricing/${slug}.png`;
    case 'blog': return `og/${lang}/blog/${slug}.jpg`; // hero photo background → JPEG
    default: throw new Error(`ogFile: unknown kind ${kind}`);
  }
}

export function ogUrl(base, lang, kind, slug) {
  return `${base}/${ogFile(lang, kind, slug)}?v=${OG_VERSION}`;
}

export function ogType(kind) {
  return kind === 'blog' ? 'image/jpeg' : 'image/png';
}
