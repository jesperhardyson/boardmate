import type { TypePair } from "@boardmate/shared";
import { checkGeneratorOptions } from "@boardmate/shared/src/childgen-settings";
import type { DataStore } from "../settings/settings-store";
import type { GeneratorSettings } from "../settings/drafts";

// The childgen:<project> document: enabled type pairs and the project's Break down options (number of suggestions,
// inherit area and sprint). Break down reads the same document (breakdown-local/local-breakdown.ts).
const docId = (projectId: string) => `childgen:${projectId}`;

/** The type pairs and options; missing options (older documents) give the defaults. No saved pairs = every
 * discovered pair (Break down's default too); a saved empty list stays empty. */
export async function loadGeneratorSettings(
  ds: DataStore,
  projectId: string,
  discovered: Promise<readonly TypePair[]> = Promise.resolve([]),
): Promise<GeneratorSettings> {
  const doc = await ds.getValue<{ pairs?: TypePair[] }>(docId(projectId));
  const pairs = Array.isArray(doc?.pairs) ? doc.pairs : [...(await discovered)];
  return { pairs, ...checkGeneratorOptions(doc) };
}

/** Writes the whole document: the pairs and the options, so neither is lost. */
export async function saveGeneratorSettings(ds: DataStore, projectId: string, s: GeneratorSettings): Promise<void> {
  await ds.setValue(docId(projectId), { pairs: s.pairs, maxSuggestions: s.maxSuggestions, inheritPaths: s.inheritPaths });
}
