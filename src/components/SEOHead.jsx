import { Helmet } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { buildSeo, LANGS, jsonLdString } from '../seo/seo';

// Runtime head tags. All values come from buildSeo() — the same function the
// build-time prerender uses — so the rendered DOM and the static HTML agree.
// main.jsx removes the static copies (data-seo) before mount, leaving one set.
export default function SEOHead() {
  const { i18n } = useTranslation();
  const location = useLocation();
  const first = location.pathname.split('/').filter(Boolean)[0];
  const lang = LANGS.includes(first) ? first : 'en';
  const seo = buildSeo(location.pathname, i18n.getFixedT(lang));

  const tags = [
    <title key="title">{seo.title}</title>,
    <meta key="desc" name="description" content={seo.description} />,
    <meta key="robots" name="robots" content={seo.robots} />,
  ];
  if (seo.canonical) tags.push(<link key="canonical" rel="canonical" href={seo.canonical} />);
  seo.alternates.forEach((a) => tags.push(<link key={`alt-${a.hreflang}`} rel="alternate" hrefLang={a.hreflang} href={a.href} />));
  tags.push(
    <meta key="og:type" property="og:type" content={seo.ogType} />,
    <meta key="og:site_name" property="og:site_name" content="GEMBA IT" />,
    <meta key="og:title" property="og:title" content={seo.title} />,
    <meta key="og:description" property="og:description" content={seo.description} />,
  );
  if (seo.canonical) tags.push(<meta key="og:url" property="og:url" content={seo.canonical} />);
  tags.push(<meta key="og:locale" property="og:locale" content={seo.locale} />);
  seo.localeAlternates.forEach((l) => tags.push(<meta key={`ogl-${l}`} property="og:locale:alternate" content={l} />));
  tags.push(
    <meta key="og:image" property="og:image" content={seo.ogImage} />,
    <meta key="og:image:type" property="og:image:type" content={seo.ogImageType} />,
    <meta key="og:image:width" property="og:image:width" content="1200" />,
    <meta key="og:image:height" property="og:image:height" content="630" />,
    <meta key="og:image:alt" property="og:image:alt" content={seo.ogImageAlt} />,
  );
  if (seo.article) {
    tags.push(
      <meta key="a:pub" property="article:published_time" content={seo.article.published} />,
      <meta key="a:mod" property="article:modified_time" content={seo.article.modified} />,
      <meta key="a:author" property="article:author" content={seo.article.author} />,
    );
    seo.article.tags.forEach((tg) => tags.push(<meta key={`a:tag-${tg}`} property="article:tag" content={tg} />));
  }
  tags.push(
    <meta key="tw:card" name="twitter:card" content="summary_large_image" />,
    <meta key="tw:title" name="twitter:title" content={seo.title} />,
    <meta key="tw:desc" name="twitter:description" content={seo.description} />,
    <meta key="tw:image" name="twitter:image" content={seo.ogImage} />,
  );
  seo.jsonLd.forEach((d, i) => tags.push(<script key={`ld-${i}`} type="application/ld+json">{jsonLdString(d)}</script>));

  return (
    <Helmet>
      <html lang={seo.lang} />
      {tags}
    </Helmet>
  );
}
