// @vitest-environment node
import { test, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Every ADO address the browser calls comes from the page via host.ts (resolveAdoUrls / pageAdoUrls for AdoUrls,
// resolveAdoBaseUrl / adoOrgBaseUrl for the base URL; both check a Server collection with adoUrlsForCollection), so a
// Server collection never gets the Services hosts. No other source file may build them from the org name.

const srcRoot = fileURLToPath(new URL("..", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

const files = () => sourceFiles(srcRoot).map((path) => relative(srcRoot, path).split("\\").join("/"));

/** Any mention (call, alias, import or passing it as a value) of `name` outside host.ts. */
const usersOf = (name: RegExp) => files().filter((path) => path !== "host.ts" && name.test(readFileSync(join(srcRoot, path), "utf8")));

test("only host.ts uses adoUrlsFor", () => {
  expect(usersOf(/\badoUrlsFor\b/)).toEqual([]);
});

test("only host.ts uses adoUrlsForCollection", () => {
  expect(usersOf(/\badoUrlsForCollection\b/)).toEqual([]);
});
