# Hidden 2026-12-23 (owner decision, PayPal compliance review)

Nothing here is served or bundled (Vite only globs `content/blog/*.{en,bg,es}.md`,
`posts.json` and `public/`). Every item below is restorable.

## Blog posts (EN/BG/ES)
- `ccipsend-success-is-not-a-receipt`, `viem-parseunits-rounding-bug`
- Restore: `git mv blog/<slug>.* ../blog/` (md + schema.json), `git mv blog/images/<slug> ../../public/images/blog/`,
  put the entry from `blog/posts-hidden.json` back into `content/blog/posts.json` (array is newest-first, by date),
  optionally restore the two internal links in `why-iscontract-now-lies-about-eoas.*.md` and
  `viem-multicall-eats-revert-reasons.*.md` (original text in `i18n-hidden.json` → `blog_internal_links_original`),
  commit, then `npm run build` (sitemap is regenerated after the commit).

## /about paragraph p4 (BaaS / multi-currency accounts / cards)
- Text: `i18n-hidden.json` → `removed_keys_restore_verbatim.<lang>["about.p4"]`.
- Restore: re-add `about.p4` in `src/i18n/{en,bg,es}.json` and add `'p4'` back to `ABOUT_PARAGRAPHS` in `src/pages/About.jsx`.

## GembaPass wording ("custodies wallets", money-transmitter sentence, "Encrypted custody")
- Old → new pairs per language: `i18n-hidden.json` → `gembapass_replacements` (swap them back).

## .well-known/ai-plugin.json
- Previous file: `ai-plugin.json.before-2026-12-23` (also in git history).
