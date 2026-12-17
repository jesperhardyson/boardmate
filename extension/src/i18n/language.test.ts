import { afterEach, expect, test, vi } from "vitest";
import { applyLanguage } from "./language";
import { flatten, localize } from "./localize";
import { t as hubT } from "./en-hub";

afterEach(() => {
  globalThis.__bmStrings = undefined;
  globalThis.__bmLang = undefined;
});

test("English loads nothing", async () => {
  const load = vi.fn();
  await applyLanguage("en", load);
  expect(load).not.toHaveBeenCalled();
  expect(globalThis.__bmLang).toBe("en");
  expect(globalThis.__bmStrings).toBeUndefined();
});

test("Swedish loads the entry's translation", async () => {
  // The chunk sets the strings itself when it runs.
  await applyLanguage("sv", async () => {
    globalThis.__bmStrings = { hub: { "hub.chat": "Chat (sv)" } };
  });
  expect(globalThis.__bmLang).toBe("sv");
  expect(hubT("hub.chat")).toBe("Chat (sv)");
  // A key the translation lacks reads in English.
  expect(hubT("hub.help")).toBe("Help");
});

test("a translation that can't load leaves the page in English", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await applyLanguage("sv", () => Promise.reject(new Error("offline")));
  expect(globalThis.__bmStrings).toBeUndefined();
  expect(hubT("hub.chat")).toBe("Chat");
});

test("flatten: strings by dotted path, lists by index", () => {
  expect(flatten("X", { a: "1", b: { c: "2" }, d: ["3", "4"], n: 5 })).toEqual({ "X.a": "1", "X.b.c": "2", "X.d.0": "3", "X.d.1": "4" });
});

test("localize reads each string when it's read, so a table made before the translation loaded still translates", () => {
  const table = localize("f", "T", { a: "A", nested: { b: "B" }, list: ["C", "D"] });
  expect(table.nested.b).toBe("B");
  globalThis.__bmStrings = { f: { "T.nested.b": "Bee", "T.list.1": "Dee" } };
  expect(table.a).toBe("A");
  expect(table.nested.b).toBe("Bee");
  expect(table.list[1]).toBe("Dee");
  expect(table.list.map((x) => x)).toEqual(["C", "Dee"]);
});

test("field names, the startup error's retry and the host's errors read the translation", async () => {
  const { fieldTitle, fieldLabel } = await import("./en-field-names");
  const { loadRetry } = await import("./en-load");
  const { writeRefused } = await import("./en-host");
  const { offTitle } = await import("./en-project-off");
  globalThis.__bmStrings = {
    "field-names": { "FIELD_NAMES.System.Title.0": "Title (sv)" },
    load: { LOAD_RETRY: "Retry (sv)" },
    host: { WRITE_REFUSED: "x {field}" },
    "project-off": { OFF_TITLE: "Off (sv)" },
  };
  expect(fieldTitle("System.Title")).toBe("Title (sv)");
  expect(fieldLabel("System.Title")).toBe("the title");
  expect(fieldTitle("Custom.X")).toBe("Custom.X");
  expect(loadRetry()).toBe("Retry (sv)");
  expect(writeRefused()).toBe("x {field}");
  expect(offTitle()).toBe("Off (sv)");
});

test("the AI runners pass the page's language to the engine (the fallback language in the prompts)", async () => {
  const { readFileSync } = await import("node:fs");
  const runners = [
    "../fields-local/local-complete.ts",
    "../fields-local/local-settings.ts",
    "../breakdown-local/local-breakdown.ts",
    "../insights-local/local-insights.ts",
    "../teststeps/local-test-steps.ts",
    "../chat-local/local-chat.ts",
  ];
  for (const r of runners) expect(readFileSync(new URL(r, import.meta.url), "utf8"), r).toContain('globalThis.__bmLang ?? "en"');
});
