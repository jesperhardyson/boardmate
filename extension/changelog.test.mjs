import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  CHANGELOG_PATH,
  announcement,
  shortHighlight,
  WHATS_NEW_END,
  WHATS_NEW_START,
  hasRelease,
  injectWhatsNew,
  main,
  parseChangelog,
  releasedVersions,
  renderWhatsNew,
} from "./changelog.mjs";

const SAMPLE = `# Changelog

Intro text that isn't a release.

<!-- A comment with a fake heading:
## [9.9.9] - 2099-01-01
-->

## [Unreleased]

### Added

- Something coming.

## [0.8.0] - 2026-12-01

A short summary of the release.

### Added

- New thing with **bold**
  that continues on the next line.

### Fixed

- A fix.

## [0.7.0] - 2026-11-15

### Improved

- Faster.

## [0.6.1] - 2026-11-05

### Fixed

- Small fix.

## [0.6.0] - 2026-11-01

### Added

- The first one.
`;

const quiet = { log: () => {}, error: () => {} };

describe("parseChangelog", () => {
  const releases = parseChangelog(SAMPLE);

  test("reads every release in order, ignores comments, and marks Unreleased", () => {
    expect(releases.map((r) => r.version)).toEqual(["Unreleased", "0.8.0", "0.7.0", "0.6.1", "0.6.0"]);
    expect(releases[0]).toMatchObject({ unreleased: true, date: null });
    expect(releases[1]).toMatchObject({ unreleased: false, date: "2026-12-01", intro: "A short summary of the release." });
  });

  test("reads categories and joins continuation lines", () => {
    expect(releases[1].categories).toEqual([
      { name: "Added", items: ["New thing with **bold** that continues on the next line."] },
      { name: "Fixed", items: ["A fix."] },
    ]);
    expect(releases[2].categories[0].name).toBe("Improved");
  });

  test("released versions skip Unreleased and undated entries", () => {
    const withUndated = parseChangelog("## [1.0.0]\n### Added\n- x\n## [0.9.0] - 2026-01-01\n### Added\n- y\n");
    expect(releasedVersions(withUndated).map((r) => r.version)).toEqual(["0.9.0"]);
    expect(hasRelease(releases, "0.7.0")).toBe(true);
    expect(hasRelease(releases, "Unreleased")).toBe(false);
    expect(hasRelease(releases, "9.9.9")).toBe(false);
  });

  test("the repo's CHANGELOG.md parses, and every category is one the site knows", () => {
    const repo = parseChangelog(readFileSync(CHANGELOG_PATH, "utf8"));
    expect(repo.length).toBeGreaterThan(0);
    for (const r of repo) {
      expect(r.categories.length, r.version).toBeGreaterThan(0);
      for (const c of r.categories) expect(["Added", "Improved", "Fixed"]).toContain(c.name);
      if (!r.unreleased) expect(r.date, r.version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

describe("What's new on the Marketplace overview", () => {
  const releases = parseChangelog(SAMPLE);
  const overview = `# Boardmate\n\nText.\n\n${WHATS_NEW_START}\n${WHATS_NEW_END}\n\n## Requirements\n`;

  test("shows the latest three released versions and a link to the full list", () => {
    const section = renderWhatsNew(releases);
    expect(section).toMatch(/^## What's new/);
    expect([...section.matchAll(/^### (\S+) \(/gm)].map((m) => m[1])).toEqual(["0.8.0", "0.7.0", "0.6.1"]);
    expect(section).not.toContain("Something coming");
    expect(section).toContain("- **Fixed:** A fix.");
    expect(section).toContain("https://boardmate.hardyson.se/changelog");
  });

  test("is empty when nothing has been released", () => {
    expect(renderWhatsNew(parseChangelog("## [Unreleased]\n### Added\n- x\n"))).toBe("");
  });

  test("replaces only what is between the markers, and running twice changes nothing", () => {
    const once = injectWhatsNew(overview, renderWhatsNew(releases));
    expect(once.startsWith("# Boardmate\n\nText.\n\n")).toBe(true);
    expect(once.endsWith(`${WHATS_NEW_END}\n\n## Requirements\n`)).toBe(true);
    expect(injectWhatsNew(once, renderWhatsNew(releases))).toBe(once);
    expect(injectWhatsNew(once, "")).toBe(overview);
  });

  test("fails without the markers", () => {
    expect(() => injectWhatsNew("# No markers", "x")).toThrow(/markers/);
  });

  test("the repo's overview.md has the markers", () => {
    const repo = readFileSync(join(import.meta.dirname, "overview.md"), "utf8");
    expect(repo.indexOf(WHATS_NEW_START)).toBeGreaterThan(-1);
    expect(repo.indexOf(WHATS_NEW_END)).toBeGreaterThan(repo.indexOf(WHATS_NEW_START));
  });
});

describe("the command line", () => {
  const dir = mkdtempSync(join(tmpdir(), "changelog-"));
  const changelog = join(dir, "CHANGELOG.md");
  writeFileSync(changelog, SAMPLE);

  test("check passes for a released version and fails (non-zero) for a missing one or Unreleased", () => {
    expect(main(["check", "0.8.0", "--changelog", changelog], quiet)).toBe(0);
    expect(main(["check", "0.9.0", "--changelog", changelog], quiet)).toBe(1);
    expect(main(["check", "Unreleased", "--changelog", changelog], quiet)).toBe(1);
    expect(main(["check", "--changelog", changelog], quiet)).toBe(2);
  });

  test("whats-new writes the section into the overview, idempotently", () => {
    const overview = join(dir, "overview.md");
    writeFileSync(overview, `Top\n${WHATS_NEW_START}\n${WHATS_NEW_END}\nBottom\n`);
    expect(main(["whats-new", "--changelog", changelog, "--overview", overview], quiet)).toBe(0);
    const first = readFileSync(overview, "utf8");
    expect(first).toContain("### 0.8.0 (2026-12-01)");
    main(["whats-new", "--changelog", changelog, "--overview", overview], quiet);
    expect(readFileSync(overview, "utf8")).toBe(first);
  });
});

describe("the site's announcement", () => {
  test("names the latest released version with the first bullet, shortened, and links its anchor", () => {
    const releases = parseChangelog(SAMPLE);
    expect(announcement(releases)).toEqual({
      version: "0.8.0",
      label: "New in v0.8.0",
      highlight: "New thing with bold that continues…",
      href: "/changelog/#v0-8-0",
    });
  });

  test("prefers an explicit highlight comment, which is not shown as text", () => {
    const releases = parseChangelog(
      "## [1.2.0] - 2027-01-02\n<!-- highlight: Test steps for test cases -->\n\nIntro.\n\n### Added\n\n- Something long, with a comma.\n",
    );
    expect(releases[0]).toMatchObject({ highlight: "Test steps for test cases", intro: "Intro." });
    expect(announcement(releases)).toMatchObject({ label: "New in v1.2.0", highlight: "Test steps for test cases" });
    expect(shortHighlight({ highlight: null, categories: [{ name: "Fixed", items: ["A **short** fix, and more"] }] })).toBe("A short fix");
  });

  test("falls back to the Preview before the first release", () => {
    expect(announcement(parseChangelog("## [Unreleased]\n### Added\n- x\n"))).toEqual({
      version: null,
      label: "Preview",
      highlight: "See what's coming",
      href: "/changelog/",
    });
  });
});
