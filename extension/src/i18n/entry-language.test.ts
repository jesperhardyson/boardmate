// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

// The entry list from the build configuration (a .mjs file without types).
const ENTRIES = JSON.parse(
  /ENTRIES = (\[[^\]]*\])/.exec(readFileSync(new URL("../../build-config.mjs", import.meta.url), "utf8"))![1]!,
) as string[];

// A guard against a forgotten entry: each one sets its language from the organization's setting before it renders,
// with its own Swedish chunk (the bundle test checks that chunk covers the entry's strings).
test("the entry list has all ten entries", () => expect(ENTRIES).toHaveLength(10));

test.each(ENTRIES)("%s sets the organization's language before its first render", (entry) => {
  const src = readFileSync(new URL(`../${entry}/index.tsx`, import.meta.url), "utf8");
  expect(src).toMatch(/apply(Org)?Language\(/);
  expect(src).toContain(`import("../i18n/sv/${entry}")`);
});
