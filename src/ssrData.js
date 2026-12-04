import { createContext } from 'react';

// Data the build-time prerender (src/entry-server.jsx) hands to pages that
// otherwise load content asynchronously in the browser (blog markdown).
export const SsrDataContext = createContext(null);
