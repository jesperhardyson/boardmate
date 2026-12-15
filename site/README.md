# Boardmate product site

The static marketing and legal site at <https://boardmate.hardyson.se>, built with [Astro](https://astro.build).
It serves the links the Visual Studio Marketplace listing points to (get started, docs, support, privacy policy,
terms).

`site/` is a standalone package, **not** an npm workspace: it has its own `package.json` and `package-lock.json`, and
the root CI (`ci.yml`) ignores `site/**`. It reads `../CHANGELOG.md` and `../extension/changelog.mjs` from the
monorepo.

## Develop

```sh
cd site
npm install
npm run dev       # http://localhost:4321
```

- Pages live in `src/pages/` (`legal/` holds terms, privacy and DPA).
- The publisher's legal details (legal name, country, email, organization number, registered address) are in
  **`src/config.ts`** only. The terms and privacy policy show the organization number and address lines only when
  `orgNumber` and `address` are filled in.
- Legal pages show their "Last updated" date (`LEGAL_UPDATED` in the same file, or the page's own `updated`): bump it
  whenever a legal text changes.
- No external fonts or scripts, no cookies and no analytics.
- `/pricing` and `/legal/refund` are gone; `redirects` in `astro.config.mjs` keeps them as redirects because published
  Marketplace listings link them.

## Build and test

```sh
npm run build     # static output in dist/
npm run preview   # serve dist/ locally
npm test          # astro build + node --test routes.test.mjs
```

`routes.test.mjs` checks that every route and the sitemap are built, that every page's footer links the terms and
privacy pages and the support email, that no page contains placeholder text, sells anything or loads analytics, that
the old addresses redirect, and the search and legal details (titles, structured data, robots.txt).

## GitHub Pages

[`.github/workflows/site.yml`](../.github/workflows/site.yml) runs `npm test` on pull requests that touch the site,
and on `main` uploads `dist/` and deploys it to GitHub Pages. `public/CNAME` sets the domain,
`boardmate.hardyson.se`; GitHub Pages serves `dist/404.html` for unknown paths and provides HTTPS.

Set up once, by the repository owner:

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. **Settings → Pages → Custom domain:** `boardmate.hardyson.se`, then **Enforce HTTPS** once the certificate is ready.
3. At the DNS provider, point `boardmate.hardyson.se` with a `CNAME` record to `<owner>.github.io`.

The build reads `../CHANGELOG.md` and `../extension/changelog.mjs`, so the workflow checks out the whole repository.
