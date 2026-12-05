import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { products } from '../data/products';
import ProductCard from '../components/ProductCard';

// Each GEMBA IT product links out to its own domain (brand brief 2026-12-05).
// GEMBA RECORDS is not one of the software products, so it gets no outbound link here.
const NO_OUTBOUND = new Set(['gembarecords']);

export default function Products() {
  const { t, i18n } = useTranslation();
  const { lang: paramLang } = useParams();
  const lang = paramLang && ['en', 'bg', 'es'].includes(paramLang) ? paramLang : (i18n.language || 'en');
  const sorted = [...products].sort((a, b) => a.order - b.order);

  return (
    <div className="max-w-5xl mx-auto px-4 py-16">
      <h1
        className="text-3xl sm:text-4xl font-bold mb-2 animate-fade-up"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        {t('products.page_title')}
      </h1>
      <p
        className="text-base mb-10 animate-fade-up delay-100"
        style={{ color: 'var(--text-secondary)' }}
      >
        {t('products.subtitle')}
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 animate-fade-up delay-200">
        {sorted.map(product => {
          const site = product.appUrl && !NO_OUTBOUND.has(product.slug) ? product.appUrl : null;
          return (
            <div key={product.slug} className="flex flex-col gap-2">
              <div className="flex-1 grid"><ProductCard product={product} lang={lang} /></div>
              {site ? (
                <a
                  href={site}
                  target="_blank"
                  rel="noopener"
                  className="text-sm no-underline px-1"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {new URL(site).host} ↗
                </a>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
