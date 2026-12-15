// /changelog.xml: an RSS feed of the released versions in CHANGELOG.md (Unreleased is left out).
import type { APIRoute } from "astro";
import { SITE } from "../config";
import { releaseId, releases } from "../lib/changelog";

const escape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const GET: APIRoute = () => {
  const released = releases.filter((r) => !r.unreleased && r.date);
  const items = released
    .map((r) => {
      const link = `${SITE.url}/changelog/#${releaseId(r)}`;
      const text = [r.intro, ...r.categories.flatMap((c) => c.items.map((i) => `${c.name}: ${i.replace(/\*\*|`/g, "")}`))]
        .filter(Boolean)
        .join("\n");
      return `    <item>
      <title>Boardmate ${escape(r.version)}</title>
      <link>${link}</link>
      <guid isPermaLink="false">boardmate-${escape(r.version)}</guid>
      <pubDate>${new Date(`${r.date}T00:00:00Z`).toUTCString()}</pubDate>
      <description>${escape(text)}</description>
    </item>`;
    })
    .join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Boardmate for Azure DevOps: changelog</title>
    <link>${SITE.url}/changelog/</link>
    <description>New features, improvements and fixes in Boardmate for Azure DevOps.</description>
    <language>en</language>
${items}
  </channel>
</rss>
`;
  return new Response(body, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
};
