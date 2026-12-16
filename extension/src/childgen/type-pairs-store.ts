import type { TypePair } from "@boardmate/shared";
import { checkGeneratorOptions } from "@boardmate/shared/src/childgen-settings";
import type { DataStore } from "../settings/settings-store";
import type { GeneratorSettings } from "../settings/drafts";

// The childgen:<project> document: enabled type pairs and the project's Break down options (number of suggestions,
// inherit area and sprint). Break down reads the same document (breakdown-local/local-breakdown.ts).
const docId = (projectId: string) => `childgen:${projectId}`;

const isStr = (x: unknown): x is string => typeof x === "string";

/** A stored pair as a TypePair, or null: anyone with the extension can write the document. */
function toPair(x: unknown): TypePair | null {
  const o = x as Record<string, unknown> | null;
  if (typeof o !== "object" || o === null || !isStr(o.parentType) || !isStr(o.childType)) return null;
  if (o.relation !== "parent-child" && o.relation !== "tests") return null;
  return { parentType: o.parentType, childType: o.childType, relation: o.relation };
}

/** Thrown when there are no saved pairs and the discovered ones couldn't be read: the section is unreadable. */
export class PairsUnknown extends Error {
  constructor() {
    super("The project's type pairs couldn't be read.");
  }
}

/**
 * The type pairs and options; missing options (older documents) give the defaults. No saved pairs = every
 * discovered pair (Break down's default too); a saved empty list stays empty. Malformed pairs are dropped.
 * `discovered` resolving to null = the discovery failed: without saved pairs that throws PairsUnknown, so the
 * section is never saved with an empty list (which would turn Break down off for every type).
 */
export async function loadGeneratorSettings(
  ds: DataStore,
  projectId: string,
  discovered: Promise<readonly TypePair[] | null> = Promise.resolve([]),
): Promise<GeneratorSettings> {
  const doc = await ds.getValue<{ pairs?: unknown }>(docId(projectId));
  let pairs: TypePair[];
  if (Array.isArray(doc?.pairs)) {
    pairs = doc.pairs.map(toPair).filter((p): p is TypePair => p !== null);
  } else {
    const found = await discovered;
    if (found === null) throw new PairsUnknown();
    pairs = [...found];
  }
  return { pairs, ...checkGeneratorOptions(doc) };
}

/** Writes the whole document: the pairs and the options, so neither is lost. */
export async function saveGeneratorSettings(ds: DataStore, projectId: string, s: GeneratorSettings): Promise<void> {
  await ds.setValue(docId(projectId), { pairs: s.pairs, maxSuggestions: s.maxSuggestions, inheritPaths: s.inheritPaths });
}
