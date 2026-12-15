import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  CHANGELOG_URL,
  DOC_LINKS,
  DOCS_URL,
  HELP_SECTIONS,
  STUCK_LINKS,
} from "./extension/src/help/help-content";

// The design specs live in the private archive, not here. A reference to one by name
// (`YYYY-MM-DD-<topic>-design.md`) must point to a file in docs/specs/, otherwise it is a dead link.
test("no reference to a dated design spec that isn't in the repository", () => {
  const root = import.meta.dirname;
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter((f) => /\.(ts|tsx|mjs|js|css|md|json|yml)$/.test(f) && f !== "package-lock.json");
  const dead: string[] = [];
  for (const f of files) {
    readFileSync(join(root, f), "utf8").split("\n").forEach((line, i) => {
      for (const m of line.matchAll(/\b(20\d\d-\d\d-\d\d-[a-z][a-z0-9-]*[a-z0-9])/g)) {
        const name = m[1]!.replace(/-design$/, "");
        if (!existsSync(join(root, "docs/specs", `${name}-design.md`))) dead.push(`${f}:${i + 1}: ${m[1]}`);
      }
    });
  }
  expect(dead).toEqual([]);
});

// The Help view links out to the product site. A renamed page or heading would otherwise be a silent dead link for users.
test("every link on the Help page points to a page and heading that exist on the site", () => {
  const root = import.meta.dirname;
  const urls = [
    DOCS_URL,
    CHANGELOG_URL,
    ...HELP_SECTIONS.flatMap((s) => s.rows.flatMap((r) => r.href ?? [])),
    ...STUCK_LINKS.map((l) => l.href),
    ...DOC_LINKS.map((l) => l.href),
  ];
  const slug = (heading: string) =>
    heading.toLowerCase().replace(/[^a-z0-9 -]/g, "").trim().replace(/ /g, "-");
  const fileFor = (path: string) => {
    if (path === "/docs/") return "site/src/pages/docs/index.astro";
    if (path.startsWith("/docs/")) return `site/src/content/docs/${path.slice(6, -1)}.md`;
    return `site/src/pages/${path.slice(1, -1)}.astro`;
  };
  const dead: string[] = [];
  for (const url of urls) {
    const { pathname, hash } = new URL(url);
    const file = join(root, fileFor(pathname));
    if (!existsSync(file)) {
      dead.push(`${url}: no ${fileFor(pathname)}`);
      continue;
    }
    if (hash) {
      const headings = [...readFileSync(file, "utf8").matchAll(/^## (.+)$/gm)].map((m) => slug(m[1]!));
      if (!headings.includes(hash.slice(1))) dead.push(`${url}: no such heading`);
    }
  }
  expect(dead).toEqual([]);
});
