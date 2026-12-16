// Search metadata: the <title> rule, each page's social image path, and the structured data (schema.org JSON-LD) that
// Base.astro emits. Every structured-data builder takes what the page itself shows, so the markup never claims
// anything that isn't on the page.
import { LEGAL, LINKS, SITE } from "../config";

export type JsonLd = Record<string, unknown>;

const BRAND_SUFFIXES = [` · ${SITE.name}`, " · Boardmate"];
export const TITLE_MAX = 60;

/** The page's <title>: the heading plus the longest brand suffix that keeps it within 60 characters. */
export function fullTitle(title: string): string {
  if (title.includes("Boardmate")) return title;
  for (const suffix of BRAND_SUFFIXES) if ((title + suffix).length <= TITLE_MAX) return title + suffix;
  return title;
}

/** The generated social image for a page path: "/" → null (the hand-made og-image.png), "/docs/guides/chat/" → "/og/docs/guides/chat.png". */
export function ogImagePath(pathname: string): string | null {
  const clean = pathname.replace(/\.html$/, "").replace(/^\/+|\/+$/g, "");
  return clean ? `/og/${clean}.png` : null;
}

const abs = (path: string) => new URL(path, SITE.url).href;

const ORG_ID = `${LINKS.publisherSite}/#organization`;
const SITE_ID = `${SITE.url}/#website`;
const APP_ID = `${SITE.url}/#software`;

export function organization(): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: LEGAL.publisher,
    url: LINKS.publisherSite,
    logo: abs("/logo.png"),
    email: LEGAL.email,
    contactPoint: { "@type": "ContactPoint", contactType: "customer support", email: LEGAL.email, availableLanguage: "English" },
  };
}

export function website(): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": SITE_ID,
    name: SITE.name,
    url: `${SITE.url}/`,
    inLanguage: "en",
    publisher: { "@id": ORG_ID },
  };
}

/** The product. Boardmate is free, so its one offer has the price 0. */
export function softwareApplication(description: string, image: string): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": APP_ID,
    name: SITE.name,
    description,
    url: `${SITE.url}/`,
    image,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, Azure DevOps Services, Azure DevOps Server 2022+",
    inLanguage: "en",
    installUrl: LINKS.marketplace,
    publisher: { "@type": "Organization", "@id": ORG_ID, name: LEGAL.publisher, url: LINKS.publisherSite, logo: abs("/logo.png") },
    offers: { "@type": "Offer", price: "0", priceCurrency: "EUR", url: LINKS.marketplace },
  };
}

export interface Faq {
  q: string;
  a: string;
}

/** A FAQPage from the questions and answers the page shows (as plain text). */
export function faqPage(faqs: Faq[], url: string): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    url,
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

/** HTML to plain text as a reader sees it: tags removed, the common entities decoded, whitespace collapsed. */
export function htmlText(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** The questions (<h2>) and answers (everything up to the next <h2>) of a rendered FAQ page. */
export function faqsFromHtml(html: string): Faq[] {
  return html
    .split(/<h2\b/)
    .slice(1)
    .map((block) => {
      const [heading, ...rest] = block.split("</h2>");
      return { q: htmlText(heading.slice(heading.indexOf(">") + 1)), a: htmlText(rest.join("")) };
    })
    .filter((f) => f.q && f.a);
}

export interface Crumb {
  name: string;
  /** Path on this site. */
  href: string;
}

/** A BreadcrumbList matching the visible breadcrumbs. */
export function breadcrumbList(crumbs: Crumb[]): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: abs(c.href) })),
  };
}

/** A documentation page. */
export function techArticle(page: { headline: string; description: string; url: string; image: string; section: string }): JsonLd {
  const hardyson = { "@type": "Organization", "@id": ORG_ID, name: LEGAL.publisher, url: LINKS.publisherSite };
  return {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: page.headline,
    description: page.description,
    url: page.url,
    mainEntityOfPage: page.url,
    image: page.image,
    articleSection: page.section,
    inLanguage: "en",
    author: hardyson,
    publisher: { ...hardyson, logo: { "@type": "ImageObject", url: abs("/logo.png") } },
  };
}

/** JSON for a <script type="application/ld+json"> block: no "<" so it can never close the script element. */
export function jsonLdText(data: JsonLd): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
