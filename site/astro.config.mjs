// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import ogImages from "./integrations/og-images.mjs";

// Boardmate's product site: static pages only, published to GitHub Pages by .github/workflows/site.yml
// (public/CNAME sets the domain).
export default defineConfig({
  site: "https://boardmate.hardyson.se",
  output: "static",
  trailingSlash: "ignore",
  // Pages that are gone, kept as redirects because published Marketplace listings link them. GitHub Pages has no
  // server-side redirects, so Astro writes each one as a small HTML page that redirects.
  redirects: {
    "/pricing": "/#free",
    "/legal/refund": "/legal/terms/",
  },
  // Keep the line breaks between text and inline tags: compressing them drops the space ("See the<a>").
  compressHTML: false,
  // Ship every script as a file, never inline, so the pages stay compatible with a strict CSP (script-src 'self').
  vite: { build: { assetsInlineLimit: 0 } },
  // Smart chroma subsampling keeps coloured text and thin lines crisp in WebP.
  image: { service: { entrypoint: "astro/assets/services/sharp", config: { webp: { smartSubsample: true } } } },
  // The 404 page and the redirects are not for search engines.
  integrations: [
    sitemap({
      filter: (page) => {
        const path = new URL(page).pathname;
        return !path.startsWith("/404") && !path.startsWith("/pricing") && !path.startsWith("/legal/refund");
      },
    }),
    // One social image per page, drawn after the build (falls back to public/og-image.png if drawing fails).
    ogImages(),
  ],
});
