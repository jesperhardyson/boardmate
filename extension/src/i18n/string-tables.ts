// The keys a translation file must have: what the parity test checks and what a translator fills in. Test and
// tooling code only (never imported by the extension).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { flatten } from "./localize";

export const I18N_DIR = fileURLToPath(new URL(".", import.meta.url));

/** The English string files: `en.ts` and `en-*.ts`, without tests. */
export function englishFiles(): string[] {
  return readdirSync(I18N_DIR)
    .filter((f) => /^en(-[a-z0-9-]+)?\.ts$/.test(f))
    .sort();
}

/** `en-hub.ts` → `hub`, `en.ts` → `base`: the key the translation is stored under. */
export const fileId = (file: string): string => (file === "en.ts" ? "base" : file.replace(/^[a-z]{2}-/, "").replace(/\.ts$/, ""));

/** The translation file for an English file in another language: `en-hub.ts` → `sv-hub.ts`, `en.ts` → `sv.ts`. */
export const translationFile = (file: string, lang: string): string => file.replace(/^en/, lang);

/**
 * Every string of an English file by its key. A flat table named `en…` gives its own keys; any other exported string,
 * object or list is flattened under its export name (`CONNECTION.modes.personal.name`). Re-exports and functions don't
 * count: only the file's own `export const` declarations.
 */
export async function englishStrings(file: string): Promise<Record<string, string>> {
  const mod = (await import(/* @vite-ignore */ join(I18N_DIR, file))) as Record<string, unknown>;
  const own = [...readFileSync(join(I18N_DIR, file), "utf8").matchAll(/^export const (\w+)/gm)].map((m) => m[1]!);
  const out: Record<string, string> = {};
  for (const name of own) {
    const value = mod[name];
    if (typeof value === "function" || value === undefined) continue;
    Object.assign(out, flatten(/^en([A-Z]\w*)?$/.test(name) ? "" : name, value));
  }
  return out;
}

/** The `{placeholders}` a string fills in. */
export const placeholders = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
