import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { ThemeProvider } from './components/ThemeContext';
import './i18n/i18n';
import './index.css';
import App from './App';

// The prerendered HTML carries static SEO tags (data-seo) for crawlers that do
// not run JS. Drop them before React mounts: SEOHead renders the same values,
// so a rendered page ends up with exactly one canonical / hreflang / og set.
document.querySelectorAll('head [data-seo]').forEach((el) => el.remove());

// #root holds prerendered page content; createRoot replaces it with the live app.
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <HelmetProvider>
      <BrowserRouter>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </BrowserRouter>
    </HelmetProvider>
  </StrictMode>
);
