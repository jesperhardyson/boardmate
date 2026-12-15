// @vitest-environment node
import { test, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Every ADO address the browser calls comes from the page (host.ts: resolveAdoUrls / pageAdoUrls), so a Server
// collection never gets the Services hosts. No other source file may build them from the org name.

const srcRoot = fileURLToPath(new URL("..", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

test("only host.ts calls adoUrlsFor(", () => {
  const offenders = sourceFiles(srcRoot)
    .map((path) => relative(srcRoot, path).split("\\").join("/"))
    .filter((path) => path !== "host.ts" && /\badoUrlsFor\(/.test(readFileSync(join(srcRoot, path), "utf8")));
  expect(offenders).toEqual([]);
});
