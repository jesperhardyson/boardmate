// @vitest-environment node
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { I18N_DIR, englishFiles, englishStrings, fileId, placeholders, translationFile } from "./string-tables";

// Every translation has exactly the English file's keys, and each string the same {placeholders}: a missing key would
// show English in a Swedish page, an extra one is dead text, and a lost placeholder drops data from the message.
const LANGS = ["sv"];

describe.each(LANGS)("%s translation", (lang) => {
  test.each(englishFiles())("%s", async (file) => {
    const en = await englishStrings(file);
    const target = translationFile(file, lang);
    expect(existsSync(join(I18N_DIR, target)), `${target} is missing`).toBe(true);
    // A translation file adds its strings to globalThis.__bmStrings under the file id when it runs.
    await import(/* @vite-ignore */ join(I18N_DIR, target));
    const tr: Record<string, unknown> = globalThis.__bmStrings?.[fileId(file)] ?? {};
    // Cleared again, or the English tables read the Swedish strings in the tests after this one.
    globalThis.__bmStrings = undefined;
    const missing = Object.keys(en).filter((k) => !Object.hasOwn(tr, k));
    const extra = Object.keys(tr).filter((k) => !Object.hasOwn(en, k));
    expect({ missing, extra }).toEqual({ missing: [], extra: [] });
    for (const [k, v] of Object.entries(tr)) {
      expect(typeof v === "string" && v.trim() !== "", `${target}: ${k} is empty`).toBe(true);
      expect(placeholders(v as string), `${target}: ${k}`).toEqual(placeholders(en[k]!));
    }
  });

  test("no translation file without an English file", () => {
    const english = new Set(englishFiles());
    const orphans = readdirSync(I18N_DIR)
      .filter((f) => new RegExp(`^${lang}(-[a-z0-9-]+)?\\.ts$`).test(f))
      .filter((f) => !english.has(f.replace(new RegExp(`^${lang}`), "en")));
    expect(orphans).toEqual([]);
  });
});

test("the key rule: flat tables by key, other tables by export name, re-exports not counted", async () => {
  const hub = await englishStrings("en-hub.ts");
  expect(hub["hub.chat"]).toBe("Chat");
  const conn = await englishStrings("en-connection.ts");
  expect(conn["CONNECTION.modes.personal.name"]).toBe("Personal keys");
  const chat = await englishStrings("en-chat.ts");
  expect(Object.keys(chat).some((k) => k.startsWith("FIELD_NAMES"))).toBe(false);
  expect((await englishStrings("en-field-names.ts"))["FIELD_NAMES.System.Title.0"]).toBe("Title");
});
