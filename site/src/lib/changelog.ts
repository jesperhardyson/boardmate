// The changelog for the site: CHANGELOG.md at the repo root, read at build time and parsed by the same module the
// Marketplace listing and the release check use (extension/changelog.mjs).
import source from "../../../CHANGELOG.md?raw";
import { announcement, parseChangelog, releaseAnchor } from "../../../extension/changelog.mjs";

export interface Release {
  version: string;
  date: string | null;
  unreleased: boolean;
  highlight: string | null;
  intro: string;
  categories: { name: string; items: string[] }[];
}

export const releases: Release[] = parseChangelog(source);

/** The anchor for a release: "unreleased" or "v0-6-0". */
export const releaseId = (r: Release): string => releaseAnchor(r);

/** The latest released version for the hero and the footer, or the Preview before the first release. */
export const latestAnnouncement: { version: string | null; label: string; highlight: string; href: string } =
  announcement(releases);

const escape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The small part of Markdown a changelog line uses: `code`, **bold** and [links](https://…). Everything else is text. */
export function inlineMarkdown(text: string): string {
  return escape(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/(?!\/)[^)\s]*)\)/g, '<a href="$2">$1</a>');
}

/** "2026-11-03" → "3 November 2026" (UTC, so the build machine's time zone doesn't matter). */
export function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
