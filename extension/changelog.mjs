// CHANGELOG.md (repo root) is the one list of what changed in each release. This module reads it for three users:
// - the product site's /changelog page and feed (site/src/pages/changelog.*),
// - the Marketplace listing: `whats-new` writes the latest releases into extension/overview.md between markers,
// - the prod release in CI: `check <version>` fails when the version has no entry.
//
// Usage (from the repo root):
//   node extension/changelog.mjs check <version> [--changelog <path>]
//   node extension/changelog.mjs whats-new [--changelog <path>] [--overview <path>]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const CHANGELOG_PATH = join(ROOT, "CHANGELOG.md");
export const OVERVIEW_PATH = join(ROOT, "extension", "overview.md");
export const CHANGELOG_URL = "https://boardmate.hardyson.se/changelog";
export const WHATS_NEW_START = "<!-- whats-new:start -->";
export const WHATS_NEW_END = "<!-- whats-new:end -->";

/**
 * @typedef {{ name: string, items: string[] }} ChangelogCategory
 * @typedef {{ version: string, date: string | null, unreleased: boolean, highlight: string | null, intro: string, categories: ChangelogCategory[] }} ChangelogRelease
 */

const RELEASE = /^## \[([^\]]+)\](?:\s+-\s+(\d{4}-\d{2}-\d{2}))?\s*$/;
const CATEGORY = /^### (.+?)\s*$/;
const ITEM = /^[-*] (.*)$/;

/**
 * The releases in the file's order (newest first). HTML comments are ignored; a bullet's indented continuation
 * lines are joined onto it.
 * @param {string} markdown
 * @returns {ChangelogRelease[]}
 */
export function parseChangelog(markdown) {
  // `<!-- highlight: … -->` under a release heading is kept (as a marker line); every other comment is dropped.
  const text = markdown
    .replace(/\r\n/g, "\n")
    .replace(/^<!--\s*highlight:\s*([^\n]*?)\s*-->\s*$/gm, "\u0000highlight $1")
    .replace(/<!--[\s\S]*?-->/g, "");
  /** @type {ChangelogRelease[]} */
  const releases = [];
  /** @type {ChangelogRelease | null} */
  let release = null;
  /** @type {ChangelogCategory | null} */
  let category = null;
  const intro = [];

  for (const line of text.split("\n")) {
    const head = RELEASE.exec(line);
    if (head) {
      if (release) release.intro = intro.splice(0).join(" ").trim();
      const unreleased = head[1].toLowerCase() === "unreleased";
      release = {
        version: unreleased ? "Unreleased" : head[1],
        date: head[2] ?? null,
        unreleased,
        highlight: null,
        intro: "",
        categories: [],
      };
      releases.push(release);
      category = null;
      continue;
    }
    if (!release) continue;
    if (line.startsWith("## ")) {
      // A level-2 heading that isn't a release ends the list of releases.
      release.intro = intro.splice(0).join(" ").trim();
      release = null;
      continue;
    }
    if (line.startsWith("\u0000highlight ")) {
      release.highlight = line.slice("\u0000highlight ".length).trim() || null;
      continue;
    }
    const cat = CATEGORY.exec(line);
    if (cat) {
      category = { name: cat[1], items: [] };
      release.categories.push(category);
      continue;
    }
    const item = ITEM.exec(line);
    if (item && category) {
      category.items.push(item[1].trim());
      continue;
    }
    if (/^\s+\S/.test(line) && category && category.items.length > 0) {
      category.items[category.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    if (!category && line.trim()) intro.push(line.trim());
  }
  if (release) release.intro = intro.join(" ").trim();
  return releases;
}

/** Released versions only (with a version number and a date), newest first. */
export function releasedVersions(releases) {
  return releases.filter((r) => !r.unreleased && r.date);
}

/** True when the changelog has a dated entry for exactly this version. */
export function hasRelease(releases, version) {
  return releasedVersions(releases).some((r) => r.version === version);
}

/** A release's anchor on /changelog: "unreleased" or "v0-6-0". */
export function releaseAnchor(release) {
  return release.unreleased ? "unreleased" : `v${release.version.replace(/[^a-z0-9]+/gi, "-")}`;
}

/** Markdown emphasis, code and links reduced to their text. */
export function plainText(markdown) {
  return markdown
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

/**
 * A release's highlight in at most `maxWords` words: the explicit `<!-- highlight: … -->` when there is one, otherwise
 * the first bullet of its first category, up to the first comma, colon or full stop.
 */
export function shortHighlight(release, maxWords = 6) {
  const source = release.highlight ?? release.categories[0]?.items[0] ?? "";
  const text = plainText(source);
  if (release.highlight) return text;
  const clause = text.split(/[,:;.](?:\s|$)/)[0].trim();
  const words = clause.split(/\s+/).filter(Boolean);
  return words.length > maxWords ? `${words.slice(0, maxWords).join(" ")}…` : clause;
}

/**
 * What the site announces: the latest released version with its highlight and anchor, or, before the first release,
 * the Preview with a link to the changelog.
 * @returns {{ version: string | null, label: string, highlight: string, href: string }}
 */
export function announcement(releases) {
  const latest = releasedVersions(releases)[0];
  if (!latest) return { version: null, label: "Preview", highlight: "See what's coming", href: "/changelog/" };
  return {
    version: latest.version,
    label: `New in v${latest.version}`,
    highlight: shortHighlight(latest),
    href: `/changelog/#${releaseAnchor(latest)}`,
  };
}

/**
 * The "What's new" Markdown for the Marketplace overview: the latest `count` releases and a link to the full list.
 * Empty when nothing has been released yet.
 */
export function renderWhatsNew(releases, count = 3) {
  const latest = releasedVersions(releases).slice(0, count);
  if (latest.length === 0) return "";
  const lines = ["## What's new", ""];
  for (const r of latest) {
    lines.push(`### ${r.version} (${r.date})`, "");
    if (r.intro) lines.push(r.intro, "");
    for (const c of r.categories) {
      for (const item of c.items) lines.push(`- **${c.name}:** ${item}`);
    }
    lines.push("");
  }
  lines.push(`The full history is at [boardmate.hardyson.se/changelog](${CHANGELOG_URL}).`);
  return lines.join("\n");
}

/**
 * The overview with the section between the markers replaced. Running it twice gives the same text.
 * @throws when the markers are missing or out of order
 */
export function injectWhatsNew(overview, section) {
  const start = overview.indexOf(WHATS_NEW_START);
  const end = overview.indexOf(WHATS_NEW_END);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`overview.md needs the markers ${WHATS_NEW_START} and ${WHATS_NEW_END}, in that order.`);
  }
  const body = section ? `\n${section}\n` : "\n";
  return overview.slice(0, start + WHATS_NEW_START.length) + body + overview.slice(end);
}

function option(args, name, fallback) {
  const i = args.indexOf(name);
  return i === -1 ? fallback : args[i + 1];
}

/** The command line. Returns the exit code. */
export function main(args, log = console) {
  const [command, ...rest] = args;
  const changelogPath = option(rest, "--changelog", CHANGELOG_PATH);
  const releases = parseChangelog(readFileSync(changelogPath, "utf8"));

  if (command === "check") {
    const version = rest[0];
    if (!version || version.startsWith("--")) {
      log.error("Usage: node extension/changelog.mjs check <version>");
      return 2;
    }
    if (!hasRelease(releases, version)) {
      log.error(
        `::error::CHANGELOG.md has no entry for ${version}. Add "## [${version}] - YYYY-MM-DD" with what changed ` +
          `(rename [Unreleased] when you release it), then publish again.`,
      );
      return 1;
    }
    log.log(`CHANGELOG.md has an entry for ${version}.`);
    return 0;
  }

  if (command === "whats-new") {
    const overviewPath = option(rest, "--overview", OVERVIEW_PATH);
    const section = renderWhatsNew(releases);
    writeFileSync(overviewPath, injectWhatsNew(readFileSync(overviewPath, "utf8"), section));
    const shown = releasedVersions(releases).slice(0, 3).map((r) => r.version);
    log.log(shown.length ? `What's new in overview.md: ${shown.join(", ")}` : "No released versions yet; What's new left empty.");
    return 0;
  }

  log.error("Usage: node extension/changelog.mjs check <version> | whats-new");
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
