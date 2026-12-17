import type { UiLanguage } from "../../../ui-language";
import {
  isValidCreateChildrenRequest,
  isValidGenerateChildrenRequest,
  MAX_CREATE_BATCH,
  MAX_SUGGESTIONS_PER_GENERATION,
  MAX_TITLE_LENGTH,
  type BacklogInfo,
  type CreateChildrenRequest,
  type CreateChildResult,
  type GenerateChildrenRequest,
  type TypePair,
  type WorkItemRef,
} from "@boardmate/shared";
import type { FieldRole } from "@boardmate/shared/src/field-roles";
import { DEFAULT_GENERATOR_OPTIONS, type GeneratorOptions } from "@boardmate/shared/src/childgen-settings";
// The children's description in simple markdown becomes formatting; plain text is handled like textToHtml.
import { markdownToHtml } from "@boardmate/shared/src/markdown-html";
import { serializeSteps, STEPS_FIELD } from "@boardmate/shared/src/test-steps";
import type { ChatMessage } from "../../chat-provider";
import { logError } from "../../log-sink";
import { ADO_NOT_RESPONDING } from "../ado-fetch";
import { descriptionFieldFor, type ResolveRole } from "../../role-fields";
import { buildChildGeneratorSystemPrompt, buildChildGeneratorUserMessage } from "../prompts/child-generator-prompt";
import { createFailureMessage } from "../workitem/create-error";
import { PARENT_CHILD_REF_NAME, postNewWorkItem, relationOp, workItemApiUrl, type CreateCtx, type PatchOp } from "../workitem/create-work-item";
import { fetchTypeFieldNames, pickDescriptionField } from "../workitem/description-field";
import type { ParentContent } from "../workitem/parent-context";
import { resolveEnabledTypePairs } from "../workitem/type-discovery";

// Break down (/ai/generate-children, /wit/create-children, /wit/child-type-pairs) from a request to its answer, without
// sign-in, access, rate limits, statistics or the AI call itself; the browser runs this.
// Everything is read and written with the user's own token.

/** A refusal with a status and a message for the user. */
export interface Refusal {
  ok: false;
  status: 400 | 502;
  error: string;
}

/** Which route a log line comes from: a fixed union, never user data. */
type Where = "generate-children.ts" | "create-children.ts";

const refuse = (status: Refusal["status"], error: string): Refusal => ({ ok: false, status, error });

/** What Break down reads, already bound to the user, the organization and the project. */
export interface BreakdownReads {
  /** The project's enabled type pairs. Throws when they can't be read. */
  enabledPairs: () => Promise<TypePair[]>;
  /** The field mapping's role for a type (null = the type lacks it, undefined = unknown). */
  resolveRole?: (type: string, role: FieldRole) => Promise<string | null | undefined>;
  /** The parent's content; null = missing, no access or another project. Throws when Azure DevOps doesn't answer. */
  parent: (parentId: number, descriptionRefs?: string[]) => Promise<ParentContent | null>;
  /** The parent's existing children; errors give []. */
  children: (parentId: number) => Promise<WorkItemRef[]>;
  /** Type name → ADO category; errors give the generic prompt. */
  typeCategories?: () => Promise<Record<string, string>>;
  /** The project's Break down options; errors give the defaults. The client never sends them. */
  generatorOptions?: () => Promise<GeneratorOptions>;
}

async function enabledPair(reads: Pick<BreakdownReads, "enabledPairs">, parentType: string, childType: string, where: Where): Promise<TypePair | Refusal> {
  let pairs: TypePair[];
  try {
    pairs = await reads.enabledPairs();
  } catch (e) {
    logError(`${where}: discoverEnabledPairs`, e);
    return refuse(502, "could not read the project's type pairs");
  }
  return pairs.find((p) => p.parentType === parentType && p.childType === childType) ?? refuse(400, "the type pair is not configured for the project");
}

async function options(reads: Pick<BreakdownReads, "generatorOptions">, where: Where): Promise<GeneratorOptions> {
  if (!reads.generatorOptions) return DEFAULT_GENERATOR_OPTIONS;
  try {
    return await reads.generatorOptions();
  } catch (e) {
    logError(`${where}: readGeneratorOptions`, e);
    return DEFAULT_GENERATOR_OPTIONS;
  }
}

export interface PreparedBreakdown {
  ok: true;
  messages: ChatMessage[];
  /** The parent's existing children (the panel shows them; the suggestions complement them). */
  existing: WorkItemRef[];
  /** The project's cap, never above the server's own cap. */
  maxSuggestions: number;
}

/** The request's shape; null = invalid ("invalid request", 400). */
export function checkGenerateRequest(raw: unknown): GenerateChildrenRequest | null {
  return isValidGenerateChildrenRequest(raw) ? raw : null;
}

/** The model's messages for a checked request. Everything that can refuse it happens here, before any answer streams. */
export async function prepareBreakdown(
  body: GenerateChildrenRequest,
  reads: BreakdownReads,
  /** The organization's language: the fallback when the work item has no text to follow. */
  defaultLanguage: UiLanguage = "en",
): Promise<PreparedBreakdown | Refusal> {
  const where: Where = "generate-children.ts";
  const pair = await enabledPair(reads, body.parentType, body.childType, where);
  if ("ok" in pair) return pair;

  // The parent's content via the roles (repro steps before description), otherwise System.Description.
  const descriptionRefs: string[] = [];
  if (reads.resolveRole) {
    for (const role of ["repro", "description"] as const) {
      const ref = await reads.resolveRole(body.parentType, role);
      if (typeof ref === "string") descriptionRefs.push(ref);
    }
  }
  let parent: ParentContent | null;
  try {
    parent = await reads.parent(body.parentId, descriptionRefs.length > 0 ? descriptionRefs : undefined);
  } catch (e) {
    logError(`${where}: fetchParent`, e);
    return refuse(502, ADO_NOT_RESPONDING);
  }
  if (!parent) return refuse(400, "work item not found");
  // Never trust the client's own claim about the parent's type (manipulated payload or stale UI, §4/TOCTOU).
  if (parent.type !== body.parentType) return refuse(400, "the parent's actual type does not match the given type");

  // Existing children, so that the suggestions complement instead of repeat. An error gives [].
  const existing = await reads.children(body.parentId);

  // The child type's category steers the prompt's guidance; looked up here, the client can never choose it.
  let childCategory: string | undefined;
  if (reads.typeCategories) {
    try {
      const categories = await reads.typeCategories();
      childCategory = Object.hasOwn(categories, body.childType) ? categories[body.childType] : undefined;
    } catch (e) {
      logError(`${where}: typeCategories`, e);
    }
  }
  const maxSuggestions = Math.min((await options(reads, where)).maxSuggestions, MAX_SUGGESTIONS_PER_GENERATION);
  const messages: ChatMessage[] = [
    { role: "system", content: buildChildGeneratorSystemPrompt(body.childType, maxSuggestions, existing.length > 0, childCategory, defaultLanguage) },
    { role: "user", content: buildChildGeneratorUserMessage(parent, body.focus, existing) },
  ];
  return { ok: true, messages, existing, maxSuggestions };
}

// A test case "Tests" its parent (verified live 2026-10-28).
const TEST_RELATION_REF_NAME = "Microsoft.VSTS.Common.TestedBy-Reverse";

/** The request's shape and size, before access is checked. */
export function checkCreateRequest(raw: unknown): CreateChildrenRequest | Refusal {
  if (!isValidCreateChildrenRequest(raw)) return refuse(400, "invalid request");
  if (raw.items.length > MAX_CREATE_BATCH) return refuse(400, `at most ${MAX_CREATE_BATCH} items per call`);
  const tooLong = raw.items.find((item) => item.title.length > MAX_TITLE_LENGTH);
  if (tooLong) return refuse(400, `the title may be at most ${MAX_TITLE_LENGTH} characters: "${tooLong.title.slice(0, 40)}…"`);
  return raw;
}

/** Creates the chosen children under the parent, one by one; each item gets its own result. */
export async function createChildItems(
  body: CreateChildrenRequest,
  reads: Pick<BreakdownReads, "enabledPairs" | "resolveRole" | "parent" | "generatorOptions">,
  ctx: CreateCtx,
): Promise<{ ok: true; results: CreateChildResult[] } | Refusal> {
  const where: Where = "create-children.ts";
  const pair = await enabledPair(reads, body.parentType, body.childType, where);
  if ("ok" in pair) return pair;

  // Never trust the client's own claim about the parent's type: verify before anything is created (TOCTOU, §4).
  let parent: ParentContent | null;
  try {
    parent = await reads.parent(body.parentId);
  } catch (e) {
    logError(`${where}: fetchParentContent`, e);
    return refuse(502, ADO_NOT_RESPONDING);
  }
  // Missing, no access or in another project (the read checks the project first): all look the same.
  if (!parent) return refuse(400, "the parent work item was not found in this project");
  if (parent.type !== body.parentType) return refuse(400, "the parent's actual type does not match the given type");

  const relRefName = pair.relation === "tests" ? TEST_RELATION_REF_NAME : PARENT_CHILD_REF_NAME;
  const parentUrl = workItemApiUrl(ctx.adoBaseUrl, body.projectId, body.parentId);
  const resolve: ResolveRole | undefined = reads.resolveRole ? (type, role) => reads.resolveRole!(type, role) : undefined;
  // The type's field list (null = unreadable): the description field when the roles don't decide, and whether the type
  // has Steps (a test case's steps are only written then).
  const typeFields = await fetchTypeFieldNames(body.childType, ctx);
  const descriptionField = resolve ? await descriptionFieldFor(body.childType, resolve, typeFields) : pickDescriptionField(typeFields);
  const writesSteps = typeFields?.has(STEPS_FIELD) ?? false;

  // The children end up in the parent's area and iteration, from the same read as the type check. With "Inherit area
  // and sprint" off they are not set, and ADO gives the project's defaults. A read error gives the default (inherit).
  const opts = await options(reads, where);
  const inheritedPaths: PatchOp[] = [];
  if (opts.inheritPaths && parent.areaPath) inheritedPaths.push({ op: "add", path: "/fields/System.AreaPath", value: parent.areaPath });
  if (opts.inheritPaths && parent.iterationPath) inheritedPaths.push({ op: "add", path: "/fields/System.IterationPath", value: parent.iterationPath });

  const results: CreateChildResult[] = [];
  for (const item of body.items) {
    let createRes: Response;
    try {
      createRes = await postNewWorkItem(ctx, body.childType, [
        { op: "add", path: "/fields/System.Title", value: item.title },
        { op: "add", path: `/fields/${descriptionField}`, value: markdownToHtml(item.description) },
        // T3: the suggested test steps, as new steps in ADO's Steps XML (texts escaped there).
        ...(writesSteps && item.steps?.length
          ? [
              {
                op: "add" as const,
                path: `/fields/${STEPS_FIELD}`,
                value: serializeSteps({ last: 0, items: [] }, item.steps.map((st) => ({ kind: "step" as const, id: 0, action: st.action, expected: st.expected }))),
              },
            ]
          : []),
        ...inheritedPaths,
        relationOp(relRefName, parentUrl),
      ]);
    } catch (e) {
      // The request never got through: nothing was created.
      logError(`${where}: create POST`, e);
      results.push({ title: item.title, status: "failed", error: "network error while creating" });
      continue;
    }
    if (!createRes.ok) {
      results.push({ title: item.title, status: "failed", error: await createFailureMessage(createRes) });
      continue;
    }
    try {
      const created = (await createRes.json()) as { id: number };
      results.push({ title: item.title, status: "created", id: created.id });
    } catch (e) {
      // ADO answered 2xx: the item MAY have been created, we just don't know its id. Calling it a network error would
      // be false and risks a duplicate on a retry.
      logError(`${where}: create response parse`, e);
      results.push({
        title: item.title,
        status: "failed",
        error: "the item was created but the response could not be parsed — check in Azure DevOps before you try again",
      });
    }
  }
  return { ok: true, results };
}

export interface ChildTypePairsAnswer {
  discovered: TypePair[];
  enabled: TypePair[];
  typeCategories?: Record<string, string>;
  backlog?: BacklogInfo;
  standardTemplates: true;
}

/** The answer of /wit/child-type-pairs: the discovered pairs, the enabled ones, and what explains the rest. */
export async function childTypePairsAnswer(reads: {
  discover: () => Promise<TypePair[]>;
  readEnabled: () => Promise<TypePair[] | null>;
  typeCategories?: () => Promise<Record<string, string>>;
  backlogInfo?: () => Promise<BacklogInfo | null>;
}): Promise<ChildTypePairsAnswer> {
  const [discovered, enabled, typeCategories, backlog] = await Promise.all([reads.discover(), reads.readEnabled(), reads.typeCategories?.(), reads.backlogInfo?.()]);
  return {
    discovered,
    enabled: resolveEnabledTypePairs(discovered, enabled),
    ...(typeCategories ? { typeCategories } : {}),
    // Optional (backward compatible): why a type may be missing among the pairs.
    ...(backlog ? { backlog } : {}),
    // The default templates per type are known: without the flag the field panel shows only the original ones.
    standardTemplates: true,
  };
}
