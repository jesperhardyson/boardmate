import { isFieldRef, MAX_VARIABLE_CHARS, TEMPLATE_FORMATS, type TemplateFormat } from "@boardmate/shared";
import { validTemplateTargets, validTemplateTypes, validTemplateWikiPages } from "@boardmate/shared/src/template-output";
import { isDocumentMissing } from "../host";
import { TEMPLATE_CONFLICT, TEMPLATE_SAVE_FAILED } from "../i18n/en-host";
import { fill } from "../i18n/en";

export interface StoredPromptTemplate {
  id: string;
  feature: string;
  title: string;
  description: string;
  system: string;
  /** Template model v2, all optional: if missing, today's behavior applies. */
  format?: TemplateFormat;
  example?: string;
  target?: string;
  /** Work item types where the template shows; missing or empty = all. */
  types?: string[];
  /** Several fields in one run: 2–4 reference names. */
  targets?: string[];
  /** Pinned wiki pages (step C): 1–3 page references. */
  wikiPages?: string[];
  /**
   * The document's __etag from the list read (not a template field, never stored as one). An update sends it, so a
   * change by someone else since the list was read is a conflict instead of being overwritten.
   */
  etag?: string | number;
}

export interface ExtensionDataManagerLike {
  getDocuments(collectionName: string): Promise<unknown[]>;
  getDocument(collectionName: string, id: string): Promise<unknown>;
  setDocument(collectionName: string, doc: unknown): Promise<unknown>;
  deleteDocument(collectionName: string, id: string): Promise<void>;
}

export interface TemplateStore {
  listOrgTemplates(): Promise<StoredPromptTemplate[]>;
  listProjectTemplates(projectId: string): Promise<StoredPromptTemplate[]>;
  saveOrgTemplate(t: StoredPromptTemplate): Promise<void>;
  saveProjectTemplate(projectId: string, t: StoredPromptTemplate): Promise<void>;
  deleteOrgTemplate(id: string): Promise<void>;
  deleteProjectTemplate(projectId: string, id: string): Promise<void>;
}

const ORG_COLLECTION = "prompt-templates-org";
const PROJECT_COLLECTION = "prompt-templates-project";
const PREFIX = "tmpl:";

// A collection that has never been written to (new install, no templates
// created) can make ADO's getDocuments reject instead of responding
// with an empty list (a 404). Without this the page gets stuck on "Loading …".
async function listDocumentsSafe(
  mgr: ExtensionDataManagerLike,
  collection: string,
): Promise<unknown[]> {
  try {
    return await mgr.getDocuments(collection);
  } catch {
    return [];
  }
}

/** The template's v2 fields, with the same checks as the engine's reader: an invalid
 * field is removed and the template falls back to today's behavior for just that one.
 */
function v2Fields(
  d: Record<string, unknown>,
): Pick<StoredPromptTemplate, "format" | "example" | "target" | "types" | "targets" | "wikiPages"> {
  const types = validTemplateTypes(d.types);
  const targets = validTemplateTargets(d.targets);
  const wikiPages = validTemplateWikiPages(d.wikiPages);
  return {
    ...(types ? { types } : {}),
    ...(targets ? { targets } : {}),
    ...(wikiPages ? { wikiPages } : {}),
    ...(TEMPLATE_FORMATS.includes(d.format as TemplateFormat) ? { format: d.format as TemplateFormat } : {}),
    ...(typeof d.example === "string" && d.example.length <= MAX_VARIABLE_CHARS ? { example: d.example } : {}),
    ...(typeof d.target === "string" && isFieldRef(d.target) ? { target: d.target } : {}),
  };
}

/** The template as it's read, and as it's written: the same checks both ways,
 * so an invalid v2 field is never saved. */
function toTemplate(doc: unknown, id: string): StoredPromptTemplate {
  const d = doc as Record<string, unknown>;
  return {
    id,
    feature: String(d.feature ?? ""),
    title: String(d.title ?? ""),
    description: String(d.description ?? ""),
    system: String(d.system ?? ""),
    ...v2Fields(d),
  };
}

const errorText = (e: unknown): string =>
  typeof e === "object" && e !== null && typeof (e as { message?: unknown }).message === "string"
    ? (e as { message: string }).message
    : String(e);

const etagOf = (doc: unknown): string | number | undefined => {
  const e = (doc as { __etag?: unknown } | null | undefined)?.__etag;
  return typeof e === "string" || typeof e === "number" ? e : undefined;
};

/** The template from a listed document, with the document's etag when it has one. */
function listed(doc: unknown, id: string): StoredPromptTemplate {
  const etag = etagOf(doc);
  return { ...toTemplate(doc, id), ...(etag !== undefined ? { etag } : {}) };
}

/** The document's current etag; null = it doesn't exist. Other read errors are thrown. */
async function currentEtag(mgr: ExtensionDataManagerLike, collection: string, docId: string): Promise<string | number | null> {
  try {
    return etagOf(await mgr.getDocument(collection, docId)) ?? null;
  } catch (e) {
    if (isDocumentMissing(e)) return null;
    throw new Error(fill(TEMPLATE_SAVE_FAILED, { error: errorText(e) }));
  }
}

// ADO's Extension Data service refuses an update without the document's current __etag. An edit sends the etag
// from the list read the editor started from (`known`), so a change by someone else in between is a conflict
// rather than silently overwritten. Without one (a new template) the document is read: only "doesn't exist"
// means new; any other read error stops the save.
async function saveWithEtag(
  mgr: ExtensionDataManagerLike,
  collection: string,
  docId: string,
  value: Record<string, unknown>,
  known: string | number | undefined,
): Promise<void> {
  const etag = known ?? (await currentEtag(mgr, collection, docId));
  try {
    await mgr.setDocument(collection, {
      ...value,
      id: docId,
      ...(etag != null ? { __etag: etag } : {}),
    });
  } catch (e) {
    // Changed (or deleted, or created) by someone else since our read? Then it's a conflict, not an unknown error.
    const now = await currentEtag(mgr, collection, docId).catch(() => undefined);
    if (now !== undefined && now !== etag) throw new Error(TEMPLATE_CONFLICT);
    throw new Error(fill(TEMPLATE_SAVE_FAILED, { error: errorText(e) }));
  }
}

/**
 * Pure logic for prompt template storage (create/list/delete), injected with an
 * ADO Extension Data manager-like surface so it can be tested without SDK side effects.
 * Prefix convention: org documents `tmpl:{id}`, project documents `tmpl:{projectId}:{id}`.
 */
export function createTemplateStore(mgr: ExtensionDataManagerLike): TemplateStore {
  return {
    async listOrgTemplates() {
      const docs = await listDocumentsSafe(mgr, ORG_COLLECTION);
      return docs.map((doc) => {
        const id = String((doc as Record<string, unknown>).id);
        return listed(doc, id.slice(PREFIX.length));
      });
    },
    async listProjectTemplates(projectId) {
      const prefix = `${PREFIX}${projectId}:`;
      const docs = await listDocumentsSafe(mgr, PROJECT_COLLECTION);
      return docs
        .filter((doc) => String((doc as Record<string, unknown>).id).startsWith(prefix))
        .map((doc) => {
          const id = String((doc as Record<string, unknown>).id);
          return listed(doc, id.slice(prefix.length));
        });
    },
    async saveOrgTemplate(t) {
      await saveWithEtag(mgr, ORG_COLLECTION, `${PREFIX}${t.id}`, { ...toTemplate(t, t.id) }, t.etag);
    },
    async saveProjectTemplate(projectId, t) {
      await saveWithEtag(mgr, PROJECT_COLLECTION, `${PREFIX}${projectId}:${t.id}`, { ...toTemplate(t, t.id) }, t.etag);
    },
    async deleteOrgTemplate(id) {
      await mgr.deleteDocument(ORG_COLLECTION, `${PREFIX}${id}`);
    },
    async deleteProjectTemplate(projectId, id) {
      await mgr.deleteDocument(PROJECT_COLLECTION, `${PREFIX}${projectId}:${id}`);
    },
  };
}
