// Checks the built site (run `astro build` first; `npm test` does both): every route exists, every page links the
// legal pages and the support address, no placeholder text slipped in, and nothing on it sells or tracks anything.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { LEGAL_UPDATED } from "./src/config.ts";
import { announcement, parseChangelog } from "../extension/changelog.mjs";

const dist = join(import.meta.dirname, "dist");
const SUPPORT_EMAIL = "support@hardyson.se";

const ROUTES = [
  "index.html",
  "get-started/index.html",
  "support/index.html",
  "docs/index.html",
  "changelog/index.html",
  "legal/terms/index.html",
  "legal/privacy/index.html",
  "legal/dpa/index.html",
  "404.html",
];

/** The old addresses that astro.config.mjs keeps as redirects, and where each one goes. */
const REDIRECTS = { "pricing/index.html": "/#free", "legal/refund/index.html": "/legal/terms/" };

/** Every built page, without the redirect pages (they are a bare meta refresh, not site pages). */
function htmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlFiles(path);
    if (Object.keys(REDIRECTS).some((rel) => path === join(dist, rel))) return [];
    return name.endsWith(".html") ? [path] : [];
  });
}

const read = (rel) => readFileSync(join(dist, rel), "utf8");

/** The page's <script> elements that a browser runs: JSON-LD data blocks are not executed (and CSP doesn't apply). */
const executableScripts = (html) =>
  [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, attrs]) => !/type="application\/ld\+json"/.test(attrs));

test("every route and the sitemap are built", () => {
  for (const route of [...ROUTES, "sitemap-index.xml"]) {
    assert.ok(existsSync(join(dist, route)), `missing dist/${route}`);
  }
});

test("every page links Terms, Privacy and the support email in the footer", () => {
  const pages = htmlFiles(dist);
  assert.ok(pages.length >= ROUTES.length);
  for (const page of pages) {
    const html = readFileSync(page, "utf8");
    const footer = html.split("<footer")[1] ?? "";
    for (const href of ["/legal/terms", "/legal/privacy"]) {
      assert.ok(footer.includes(`href="${href}`), `${page}: footer lacks a link to ${href}`);
    }
    assert.ok(footer.includes(`mailto:${SUPPORT_EMAIL}`), `${page}: footer lacks the support email`);
  }
});

// The old assistant name is assembled from parts so that this file never spells it out (see repo-hygiene.test.ts).
const OLD_NAME = new RegExp(["an", "kan"].join(""), "i");

test("no page contains placeholder text or the old assistant name", () => {
  for (const page of htmlFiles(dist)) {
    const text = readFileSync(page, "utf8");
    for (const word of [/todo/i, /lorem/i, /\btbd\b/i, OLD_NAME]) {
      assert.ok(!word.test(text), `${page} contains ${word}`);
    }
  }
});

test("the removed pages redirect: /pricing to the homepage's free section, /legal/refund to the terms", () => {
  for (const [rel, target] of Object.entries(REDIRECTS)) {
    const html = read(rel);
    assert.ok(html.includes(`<meta http-equiv="refresh" content="0;url=${target}">`), `${rel} doesn't redirect to ${target}`);
    assert.ok(html.includes('<meta name="robots" content="noindex">'), `${rel} is indexed`);
  }
  assert.ok(ids(read("index.html")).has("free"), "the homepage lacks #free");
});

test("nothing on the site sells Boardmate: no prices, trial, license purchase, checkout or Paddle", () => {
  for (const page of htmlFiles(dist)) {
    const body = text(readFileSync(page, "utf8").split("<main")[1] ?? "");
    assert.doesNotMatch(body, /Paddle|checkout|Plan & billing|Upgrade|€\d|\$\d|-day (free )?trial|money-back|Merchant of Record/i, page);
  }
});

test("the legal pages name the seller, the license and the update date", () => {
  const terms = read("legal/terms/index.html");
  assert.match(terms, /Hardyson \(Jesper Hardyson, sole proprietorship\)/);
  assert.match(terms, /Apache License, Version 2\.0/);
  assert.match(terms, /"as is"/);
  assert.match(terms, /laws of Sweden/);
  for (const page of ["terms", "privacy", "dpa"]) {
    const html = read(`legal/${page}/index.html`);
    assert.match(html, new RegExp(`Last updated ${LEGAL_UPDATED}`), `${page} lacks the update date`);
    const body = html.split('<article class="prose"')[1]?.split("</article>")[0] ?? "";
    assert.ok(body, `${page}: no article`);
    assert.doesNotMatch(body, /Paddle|Resend|Neon/, `${page} still names a former supplier`);
  }
});

test("the support page is linked from the homepage header", () => {
  const home = read("index.html");
  const header = home.split("<header")[1]?.split("</header>")[0] ?? "";
  assert.ok(header.includes('href="/support/"'));
});

const MARKETPLACE = "https://marketplace.visualstudio.com/items?itemName=Hardyson.boardmate";

test("the Marketplace listing is linked from the header and footer of every page, and from the homepage hero and free section", () => {
  for (const route of ROUTES) {
    const html = read(route);
    const header = html.split("<header")[1]?.split("</header>")[0] ?? "";
    const footer = html.split("<footer")[1] ?? "";
    assert.ok(header.includes(`href="${MARKETPLACE}"`), `${route}: header lacks the Marketplace link`);
    assert.ok(footer.includes(`href="${MARKETPLACE}"`), `${route}: footer lacks the Marketplace link`);
  }
  const home = read("index.html");
  const hero = home.split('<section class="hero')[1]?.split("</section>")[0] ?? "";
  const free = home.split('id="free"')[1]?.split("</section>")[0] ?? "";
  assert.ok(hero.includes(`href="${MARKETPLACE}"`), "hero lacks the Marketplace link");
  assert.ok(hero.includes('href="/get-started/"'), "hero lacks the get-started link");
  assert.match(hero, /<h1[^>]*>Your AI teammate in Azure&nbsp;Boards<\/h1>/);
  assert.doesNotMatch(hero, /<img\b/, "the hero shows no screenshot until new ones are taken");
  assert.ok(free.includes(`href="${MARKETPLACE}"`), "the free section lacks the Marketplace link");
});

test("the homepage has no product tour and no inline script", () => {
  const home = read("index.html");
  assert.doesNotMatch(home, /aria-roledescription="carousel"/);
  assert.doesNotMatch(home, /id="tour"/);
  for (const [, attrs, body] of executableScripts(home)) {
    assert.match(attrs, /\ssrc="/, "inline script on the homepage");
    assert.equal(body, "", "inline script on the homepage");
  }
});

const metaDescription = (html) => /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "";

// --- The documentation (/docs, from src/content/docs) ---

const DOCS_SOURCE = join(import.meta.dirname, "src/content/docs");

function docSlugs(dir = DOCS_SOURCE, prefix = "") {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return docSlugs(path, `${prefix}${name}/`);
    return name.endsWith(".md") ? [`${prefix}${name.slice(0, -3)}`] : [];
  });
}

test("every docs page is built with its own title and description, and is listed on /docs and in the sidebar", () => {
  const slugs = docSlugs();
  assert.ok(slugs.length >= 15, `only ${slugs.length} docs pages`);
  const landing = read("docs/index.html");
  for (const slug of slugs) {
    const rel = `docs/${slug}/index.html`;
    assert.ok(existsSync(join(dist, rel)), `missing dist/${rel}`);
    const html = read(rel);
    const title = /<title>([^<]+)<\/title>/.exec(html)?.[1] ?? "";
    const h1 = /<h1[^>]*>([^<]+)<\/h1>/.exec(html)?.[1] ?? "";
    // The <title> is the page's search title from the frontmatter (seoTitle), or else its heading.
    const seoTitle = /^seoTitle: "([^"]+)"$/m.exec(readFileSync(join(DOCS_SOURCE, `${slug}.md`), "utf8"))?.[1];
    assert.ok(h1, `${rel}: no heading`);
    assert.ok(title.startsWith(seoTitle ?? h1), `${rel}: the <title> doesn't start with the page's search title or heading`);
    const description = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "";
    assert.ok(description.length > 30, `${rel}: no description`);
    assert.notEqual(description, metaDescription(read("index.html")), `${rel}: uses the site's default description`);
    assert.ok(landing.includes(`href="/docs/${slug}/"`), `/docs doesn't list ${slug}`);
    assert.ok(html.includes(`href="/docs/${slug}/" aria-current="page"`), `${rel}: the sidebar doesn't mark the page`);
  }
});

test("the header and footer link the documentation", () => {
  for (const route of ROUTES) {
    const html = read(route);
    const header = html.split("<header")[1]?.split("</header>")[0] ?? "";
    const footer = html.split("<footer")[1] ?? "";
    assert.ok(header.includes('href="/docs/"'), `${route}: header lacks Docs`);
    assert.ok(footer.includes('href="/docs/"'), `${route}: footer lacks Docs`);
  }
});

/** The built file a site path points to, or null. */
function builtFile(pathname) {
  const clean = decodeURIComponent(pathname);
  const candidates = clean.endsWith("/")
    ? [`${clean}index.html`]
    : /\.[a-z0-9]+$/i.test(clean)
      ? [clean]
      : [`${clean}/index.html`, `${clean}.html`];
  for (const candidate of candidates) {
    const file = join(dist, candidate);
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

const ids = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));

test("no broken internal links or anchors on any page", () => {
  const broken = [];
  for (const page of htmlFiles(dist)) {
    const html = readFileSync(page, "utf8");
    const own = ids(html);
    for (const [, href] of html.matchAll(/\shref="([^"]+)"/g)) {
      if (/^(https?:|mailto:|\/\/)/.test(href)) continue;
      const [path, hash] = href.split("#");
      if (path === "") {
        if (hash && !own.has(hash)) broken.push(`${page}: #${hash}`);
        continue;
      }
      if (!path.startsWith("/")) continue;
      const file = builtFile(path.split("?")[0]);
      if (!file) {
        broken.push(`${page}: ${href}`);
        continue;
      }
      if (hash && file.endsWith(".html") && !ids(readFileSync(file, "utf8")).has(hash)) broken.push(`${page}: ${href}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("no page shows a product screenshot or carries the lightbox", () => {
  for (const rel of ROUTES) {
    const html = read(rel);
    assert.doesNotMatch(html, /screenshots\//, `${rel}: links a screenshot`);
    assert.doesNotMatch(html, /data-lightbox/, `${rel}: carries the lightbox`);
  }
});

test("/changelog lists every release in CHANGELOG.md with its anchor, and the footer and /docs link it", () => {
  const releases = parseChangelog(readFileSync(join(import.meta.dirname, "../CHANGELOG.md"), "utf8"));
  assert.ok(releases.length > 0, "CHANGELOG.md has no releases");
  const html = read("changelog/index.html");
  for (const r of releases) {
    const id = r.unreleased ? "unreleased" : `v${r.version.replace(/[^a-z0-9]+/gi, "-")}`;
    assert.ok(html.includes(`id="${id}"`), `/changelog lacks the anchor for ${r.version}`);
    if (r.unreleased) assert.match(html, /Upcoming/);
    else {
      assert.ok(html.includes(`>${r.version}</a>`), `/changelog lacks ${r.version}`);
      assert.ok(html.includes(`datetime="${r.date}"`), `/changelog lacks the date of ${r.version}`);
    }
    for (const c of r.categories) assert.ok(html.includes(`chip-${c.name.toLowerCase()}`), `/changelog lacks ${c.name} in ${r.version}`);
  }
  assert.ok(html.includes('href="/changelog.xml"'));
  for (const route of ROUTES) {
    const footer = read(route).split("<footer")[1] ?? "";
    assert.ok(footer.includes('href="/changelog/"'), `${route}: footer lacks the changelog`);
  }
  assert.ok(read("docs/index.html").includes('href="/changelog/"'), "/docs doesn't link the changelog");
  const feed = read("changelog.xml");
  assert.match(feed, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0">/);
  const released = releases.filter((r) => !r.unreleased && r.date);
  assert.equal([...feed.matchAll(/<item>/g)].length, released.length);
  assert.ok(!feed.includes("Unreleased"));
});

test("the hero pill and every footer name the latest release from CHANGELOG.md (or the Preview) and link the changelog", () => {
  const news = announcement(parseChangelog(readFileSync(join(import.meta.dirname, "../CHANGELOG.md"), "utf8")));
  const unescape = (t) => t.replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const pill = /<a class="hero-pill" href="([^"]+)" data-hero-pill[^>]*>([\s\S]*?)<\/a>/.exec(read("index.html"));
  assert.ok(pill, "no hero pill");
  assert.equal(pill[1], news.href);
  const text = unescape(pill[2].replace(/<[^>]+>/g, " "));
  assert.equal(text, `${news.label} ${news.highlight}`);
  const footerText = news.version ? `Boardmate v${news.version} · Changelog` : "Boardmate Preview · Changelog";
  for (const route of ROUTES) {
    const link = /<a class="footer-version" href="([^"]+)" data-footer-version>([\s\S]*?)<\/a>/.exec(read(route));
    assert.ok(link, `${route}: no version in the footer`);
    assert.equal(link[1], news.href, route);
    assert.equal(unescape(link[2]), footerText, route);
  }
  // The link target exists (the "no broken internal links" test also checks the anchor).
  assert.ok(existsSync(join(dist, "changelog/index.html")));
});

// --- Privacy: no analytics, no third-party scripts ---

test("every page runs only its own external scripts: no inline script and no analytics", () => {
  for (const page of htmlFiles(dist)) {
    const html = readFileSync(page, "utf8");
    assert.doesNotMatch(html, /vercel-analytics|_vercel\/insights|webAnalyticsBeforeSend|googletagmanager|plausible/i, `${page}: analytics`);
    for (const [, attrs, body] of executableScripts(html)) {
      assert.match(attrs, /\ssrc="\/_astro\//, `${page}: a script that isn't an external file`);
      assert.equal(body, "", `${page}: inline script`);
    }
  }
});

test("the privacy policy and the DPA say the extension sends nothing to Hardyson", () => {
  const privacy = read("legal/privacy/index.html");
  assert.match(privacy, /no Boardmate server, no telemetry and no analytics/);
  assert.match(privacy, /GitHub issues\s+are <strong>public<\/strong>/);
  assert.match(privacy, /support@hardyson\.se/);
  const dpa = read("legal/dpa/index.html");
  assert.match(dpa, /no DPA with us is needed/);
});

test("the privacy policy says the website is on GitHub Pages, with no cookies and no analytics", () => {
  const html = read("legal/privacy/index.html");
  assert.match(html, /hosted on GitHub Pages/);
  assert.match(html, /no cookies/);
  assert.match(html, /GitHub, Inc\./);
  assert.doesNotMatch(html, /Vercel|Web Analytics|visit statistics for this/);
});

test("the site is published to GitHub Pages at its own domain", () => {
  assert.equal(read("CNAME").trim(), "boardmate.hardyson.se");
  const workflow = readFileSync(join(import.meta.dirname, "../.github/workflows/site.yml"), "utf8");
  assert.match(workflow, /actions\/deploy-pages@/);
  assert.match(workflow, /path: site\/dist/);
  assert.match(workflow, /run: npm test/);
  assert.ok(!existsSync(join(import.meta.dirname, "vercel.json")), "site/vercel.json is back");
});

test("the sitemap lists the site's pages, but not the redirects", () => {
  const sitemaps = readdirSync(dist).filter((name) => /^sitemap-\d+\.xml$/.test(name));
  assert.ok(sitemaps.length > 0);
  const xml = sitemaps.map(read).join("");
  assert.ok(xml.includes("https://boardmate.hardyson.se/get-started/"), "the sitemap lacks /get-started/");
  for (const gone of ["/pricing/", "/legal/refund/"]) assert.ok(!xml.includes(`https://boardmate.hardyson.se${gone}`), `the sitemap lists ${gone}`);
});

// --- Search: robots.txt, titles, structured data and social images ---

/** Every page in dist, as [rel, html]. */
function sitePages() {
  return htmlFiles(dist)
    .map((page) => [page.slice(dist.length + 1), readFileSync(page, "utf8")]);
}

const isIndexed = (html) => !html.includes('<meta name="robots" content="noindex">');
const decode = (t) =>
  t
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const text = (html) => decode(html.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

/** The page's JSON-LD blocks, parsed (a parse error fails the test). */
function jsonLd(html, rel) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(([, body]) => {
    try {
      return JSON.parse(body);
    } catch (error) {
      assert.fail(`${rel}: JSON-LD is not valid JSON: ${error.message}`);
    }
  });
}

/** Paths in a JSON value whose value is null, undefined-ish or an empty string. */
function emptyFields(value, path = "$") {
  if (value === null || value === "" || value === "undefined" || value === "null") return [path];
  if (Array.isArray(value)) return value.flatMap((v, i) => emptyFields(v, `${path}[${i}]`));
  if (typeof value === "object") return Object.entries(value).flatMap(([k, v]) => emptyFields(v, `${path}.${k}`));
  if (typeof value === "string" && /undefined|NaN|\[object Object\]/.test(value)) return [path];
  return [];
}

test("robots.txt allows everything and points to the sitemap the build writes", () => {
  const robots = read("robots.txt");
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Allow: \/$/m);
  const sitemap = /^Sitemap: (\S+)$/m.exec(robots)?.[1];
  assert.equal(sitemap, "https://boardmate.hardyson.se/sitemap-index.xml");
  assert.ok(existsSync(join(dist, new URL(sitemap).pathname)), "the sitemap in robots.txt isn't built");
});

test("every page has lang=en, a unique title of at most 60 characters and a description of at most 155", () => {
  const titles = new Map();
  for (const [rel, html] of sitePages()) {
    assert.match(html, /<html lang="en">/, `${rel}: no lang="en"`);
    const title = decode(/<title>([^<]+)<\/title>/.exec(html)?.[1] ?? "");
    const description = decode(metaDescription(html));
    assert.ok(title.length >= 10 && title.length <= 60, `${rel}: title is ${title.length} characters: ${title}`);
    assert.ok(description.length >= (isIndexed(html) ? 50 : 20) && description.length <= 155, `${rel}: description is ${description.length} characters`);
    assert.ok(!titles.has(title), `${rel} and ${titles.get(title)} share the title "${title}"`);
    titles.set(title, rel);
    assert.equal(/<meta property="og:title" content="([^"]*)"/.exec(html)?.[1], /<title>([^<]+)<\/title>/.exec(html)?.[1], `${rel}: og:title`);
  }
  assert.equal(decode(/<title>([^<]+)<\/title>/.exec(read("index.html"))[1]), "AI assistant for Azure DevOps Boards · Boardmate");
});

test("every page has exactly one h1, and every image has an alt attribute", () => {
  for (const [rel, html] of sitePages()) {
    assert.equal([...html.matchAll(/<h1[\s>]/g)].length, 1, `${rel}: not exactly one h1`);
    for (const [img] of html.matchAll(/<img\b[^>]*>/g)) assert.match(img, /\salt(="[^"]*")?[\s>]/, `${rel}: an image without alt: ${img}`);
  }
});

test("indexed pages have a canonical URL with a trailing slash that is in the sitemap; unindexed pages have none", () => {
  const sitemapUrls = new Set(
    readdirSync(dist)
      .filter((name) => /^sitemap-\d+\.xml$/.test(name))
      .flatMap((name) => [...read(name).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])),
  );
  for (const [rel, html] of sitePages()) {
    const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
    if (!isIndexed(html)) {
      assert.equal(canonical, undefined, `${rel}: an unindexed page with a canonical URL`);
      continue;
    }
    const expected = `https://boardmate.hardyson.se/${rel.replace(/index\.html$/, "")}`;
    assert.equal(canonical, expected, `${rel}: canonical`);
    assert.ok(sitemapUrls.has(canonical), `${rel}: ${canonical} is not in the sitemap`);
    assert.equal(/<meta property="og:url" content="([^"]+)"/.exec(html)?.[1], canonical, `${rel}: og:url`);
  }
});

/** Width and height of a PNG file, from its IHDR chunk. */
function pngSize(file) {
  const buf = readFileSync(file);
  assert.equal(buf.subarray(1, 4).toString("latin1"), "PNG", `${file} is not a PNG`);
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test("every indexed page except the homepage has its own 1200×630 social image, also used for the X card", () => {
  const images = new Set();
  const fallback = readFileSync(join(dist, "og-image.png"));
  for (const [rel, html] of sitePages()) {
    const og = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
    assert.ok(og, `${rel}: no og:image`);
    assert.equal(/<meta name="twitter:image" content="([^"]+)"/.exec(html)?.[1], og, `${rel}: twitter:image differs`);
    assert.match(html, /<meta property="og:image:alt" content="Boardmate for Azure DevOps: [^"]+"/, `${rel}: no og:image:alt`);
    const path = new URL(og).pathname;
    if (rel === "index.html" || !isIndexed(html)) assert.equal(path, "/og-image.png", `${rel}: expected the default image`);
    else {
      assert.equal(path, `/og/${rel.replace(/\/index\.html$/, "")}.png`, `${rel}: social image path`);
      assert.ok(!images.has(path), `${rel}: social image shared with another page`);
      images.add(path);
    }
    const file = join(dist, path);
    assert.ok(existsSync(file), `${rel}: ${path} isn't built`);
    assert.deepEqual(pngSize(file), [1200, 630], `${path} is not 1200×630`);
    // The integration copies og-image.png when it fails to render a page's image: that must not pass as unique.
    if (path !== "/og-image.png")
      assert.ok(!readFileSync(file).equals(fallback), `${path} is byte-identical to og-image.png (render fell back)`);
  }
  assert.ok(images.size >= 20, `only ${images.size} generated social images`);
});

test("structured data: valid JSON-LD with the expected types on each kind of page", () => {
  const typesOf = (rel) => jsonLd(read(rel), rel).map((d) => d["@type"]);
  for (const [rel, html] of sitePages()) {
    for (const data of jsonLd(html, rel)) {
      assert.equal(data["@context"], "https://schema.org", `${rel}: @context`);
      assert.deepEqual(emptyFields(data), [], `${rel}: empty or undefined fields in ${data["@type"]}`);
    }
  }
  assert.deepEqual(typesOf("index.html"), ["SoftwareApplication", "Organization", "WebSite", "FAQPage"]);
  for (const slug of docSlugs()) {
    const expected = slug === "troubleshooting/faq" ? ["TechArticle", "BreadcrumbList", "FAQPage"] : ["TechArticle", "BreadcrumbList"];
    assert.deepEqual(typesOf(`docs/${slug}/index.html`), expected, slug);
  }
  for (const rel of ["get-started/index.html", "legal/privacy/index.html", "404.html"]) {
    assert.deepEqual(typesOf(rel), [], rel);
  }
});

test("structured data: the product is free, with one offer at price 0", () => {
  const app = jsonLd(read("index.html"), "index.html").find((d) => d["@type"] === "SoftwareApplication");
  assert.equal(app.name, "Boardmate for Azure DevOps");
  assert.equal(app.applicationCategory, "BusinessApplication");
  assert.equal(app.operatingSystem, "Web, Azure DevOps Services, Azure DevOps Server 2022+");
  assert.equal(app.url, "https://boardmate.hardyson.se/");
  assert.equal(app.publisher.name, "Hardyson");
  assert.equal(app.publisher.url, "https://hardyson.se");
  assert.equal(app.publisher.logo, "https://boardmate.hardyson.se/logo.png");
  assert.deepEqual(app.offers, { "@type": "Offer", price: "0", priceCurrency: "EUR", url: MARKETPLACE });
  assert.ok(existsSync(join(dist, "logo.png")));
});

test("structured data: FAQPage questions and answers are exactly the FAQs the page shows", () => {
  const faqOf = (rel) => jsonLd(read(rel), rel).find((d) => d["@type"] === "FAQPage").mainEntity;
  // The homepage: each <details> in #faq is a question (summary) and its answer.
  const home = read("index.html").split('id="faq"')[1].split("</section>")[0];
  const shown = [...home.matchAll(/<summary\b[^>]*>([\s\S]*?)<\/summary>\s*<p\b[^>]*>([\s\S]*?)<\/p>/g)].map(([, q, a]) => [text(q), text(a)]);
  assert.ok(shown.length >= 5);
  assert.deepEqual(faqOf("index.html").map((q) => [q.name, q.acceptedAnswer.text]), shown);
  // The docs FAQ: each h2 in the article is a question, and the answer is the text up to the next heading.
  const rel = "docs/troubleshooting/faq/index.html";
  const prose = read(rel).split('<div class="prose docs-prose">')[1].split('<nav class="pager"')[0];
  const sections = prose.split(/<h2\b/).slice(1).map((s) => [text(/>([\s\S]*?)<\/h2>/.exec(s)[1]), text(s.split("</h2>")[1])]);
  assert.ok(sections.length >= 5);
  const faq = faqOf(rel);
  assert.deepEqual(faq.map((q) => q.name), sections.map(([q]) => q));
  for (const [i, [, answer]] of sections.entries()) assert.equal(faq[i].acceptedAnswer.text, answer, faq[i].name);
});

test("structured data: each docs page's BreadcrumbList matches its visible breadcrumbs, and its TechArticle its heading", () => {
  for (const slug of docSlugs()) {
    const rel = `docs/${slug}/index.html`;
    const html = read(rel);
    const crumbs = html.split('<nav class="crumbs" aria-label="Breadcrumb">')[1].split("</nav>")[0];
    const visible = [...crumbs.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, li]) => ({
      name: text(li),
      href: /href="([^"]+)"/.exec(li)?.[1] ?? `/docs/${slug}/`,
    }));
    const data = jsonLd(html, rel);
    const list = data.find((d) => d["@type"] === "BreadcrumbList").itemListElement;
    assert.deepEqual(
      list.map((i) => ({ name: i.name, href: new URL(i.item).pathname + new URL(i.item).hash })),
      visible,
      rel,
    );
    assert.deepEqual(list.map((i) => i.position), visible.map((_, i) => i + 1));
    const article = data.find((d) => d["@type"] === "TechArticle");
    assert.equal(article.headline, text(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)[1]), rel);
    assert.equal(article.description, decode(metaDescription(html)), rel);
    assert.equal(article.url, `https://boardmate.hardyson.se/docs/${slug}/`);
    assert.equal(article.author.name, "Hardyson");
    assert.equal(article.publisher.name, "Hardyson");
  }
});
