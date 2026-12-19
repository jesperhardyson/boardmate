// The engine's (shared/) English messages that reach the page, as templates: {name} stands for a part the engine fills
// in. The page shows them in its language through inPageLanguage(); a test keeps each template the same as the engine's
// text. Read only by code that runs after the page has loaded, so no startup script carries the table.
import { fill, tr } from "./en";

export const enEngine = {
  "engine.notResponding": "Azure DevOps is not responding right now — try again in a moment",
  "engine.invalidRequest": "invalid request",
  "engine.notFound": "work item not found",
  "engine.notInProject": "the work item is not in the project",
  // Break down
  "engine.pairsUnreadable": "could not read the project's type pairs",
  "engine.pairNotConfigured": "the type pair is not configured for the project",
  "engine.typeMismatch": "the parent's actual type does not match the given type",
  "engine.batch": "at most {max} items per call",
  "engine.titleTooLongNamed": 'the title may be at most {max} characters: "{title}…"',
  "engine.parentNotFound": "the parent work item was not found in this project",
  "engine.createNetwork": "network error while creating",
  "engine.createdUnparsed": "the item was created but the response could not be parsed — check in Azure DevOps before you try again",
  // The chat's create card
  "engine.createRejected": "Azure DevOps rejected the work item — check the type, parent, iteration and area in the card.",
  "engine.createForbidden": "you do not have permission to create work items in this project",
  "engine.createNotFound": "the type, the parent or the project was not found in Azure DevOps",
  "engine.iterationMissing": 'The iteration "{path}" is not in the project — choose an existing path in the card or clear the field.',
  "engine.areaMissing": 'The area "{path}" is not in the project — choose an existing path in the card or clear the field.',
  "engine.typeMissing": 'the type "{type}" is not in the project. Valid types: {types}',
  "engine.parentMissing": "The parent #{id} was not found in this project — nothing was created. Choose a parent in this project.",
  "engine.noCriteriaField": "The type {type} has no field for acceptance criteria — remove them in the card and try again.",
  "engine.typeRequired": "type is required",
  "engine.typeTooLong": "the type name is too long",
  "engine.titleRequired": "title is required",
  "engine.titleTooLong": "the title can be at most {max} characters",
  "engine.parentInvalid": "parentId must be a positive integer",
  // Insights
  "engine.insightsOff": "Insights is turned off for this project",
  "engine.insightsNotForType": "Insights does not apply to this work item type",
} as const;

/** The page's own runners' messages when the AI's answer can't be used (not engine text, so not matched by pattern). */
export const enUnreadable = {
  "unreadable.breakdown": "The AI's answer couldn't be read, so nothing was suggested. Try again.",
  "unreadable.testSteps": "The AI response could not be used, try again",
  "unreadable.insights": "The AI response could not be parsed, try again",
} as const;

export const unreadable = (key: keyof typeof enUnreadable): string => tr("engine", key) ?? enUnreadable[key];

export type EngineKey = keyof typeof enEngine;

let patterns: [EngineKey, RegExp, string[]][] | undefined;

/** Each template as a pattern that captures its {parts}, built on first use. */
function compiled(): [EngineKey, RegExp, string[]][] {
  return (patterns ??= (Object.keys(enEngine) as EngineKey[]).map((key) => {
    const names: string[] = [];
    const source = enEngine[key]
      .split(/(\{\w+\})/)
      .map((part) => {
        const name = /^\{(\w+)\}$/.exec(part)?.[1];
        if (!name) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        names.push(name);
        return "(.+?)";
      })
      .join("");
    return [key, new RegExp(`^${source}$`, "s"), names];
  }));
}

/** An engine message in the page's language; a message the table doesn't know, or an English page, is left as it is. */
export function inPageLanguage(message: string): string {
  if (!globalThis.__bmStrings?.["engine"]) return message;
  for (const [key, re, names] of compiled()) {
    const m = re.exec(message);
    if (!m) continue;
    const translated = tr("engine", key);
    return translated === undefined ? message : fill(translated, Object.fromEntries(names.map((n, i) => [n, m[i + 1]!])));
  }
  return message;
}
