import type { AdoCaller } from "../auth/caller";

/** What a settings read needs: the user's token, the org's hosts and the calling extension. */
export type SettingsCaller = Pick<AdoCaller, "token" | "ado" | "extensionId">;
import {
  ADO_API_VERSION_EXTENSION_DATA,
  FEATURES,
  isFieldRef,
  MAX_FIELD_CHARS,
  MAX_VARIABLE_CHARS,
  TEMPLATE_FORMATS,
  validTemplateTargets,
  validTemplateTypes,
  validTemplateWikiPages,
  type TemplateV2Fields,
} from "@boardmate/shared";
import type { Feature } from "@boardmate/shared";
import type { PromptTemplate } from "../prompts/prompt-library";
import { adoFetch } from "../ado-fetch";

export interface StoredPromptTemplate {
  id: string;
  feature: Feature;
  title: string;
  description: string;
  system: string;
}

export interface PromptTemplateReaderDeps {
  fetchFn: typeof fetch;
  publisherId: string;
  /** The default extension, for a caller without `extensionId` (see ExtensionIds.defaultId). */
  extensionId: string;
  apiVersion?: string;
}

const ORG_COLLECTION = "prompt-templates-org";
const PROJECT_COLLECTION = "prompt-templates-project";
const SETTINGS_COLLECTION = "settings";
const ORG_PREFIX = "tmpl:";
const MAX_TITLE = 128;

/**
 * The template model's optional v2 fields, validated one at a time: an invalid value is
 * removed and the template falls back to the current behavior for that field.
 * The admin page writes the documents, but the engine does not trust their shape.
 */
function v2Fields(doc: Record<string, unknown>): TemplateV2Fields {
  const out: TemplateV2Fields = {};
  if ((TEMPLATE_FORMATS as readonly unknown[]).includes(doc.format)) out.format = doc.format as TemplateV2Fields["format"];
  if (typeof doc.example === "string" && doc.example.length <= MAX_VARIABLE_CHARS) out.example = doc.example;
  if (typeof doc.target === "string" && isFieldRef(doc.target)) out.target = doc.target;
  const targets = validTemplateTargets(doc.targets);
  if (targets) out.targets = targets;
  const types = validTemplateTypes(doc.types);
  if (types) out.types = types;
  const wikiPages = validTemplateWikiPages(doc.wikiPages);
  if (wikiPages) out.wikiPages = wikiPages;
  return out;
}

const INLINE_ID = "trial-run";

/**
 * A template straight from the editor (test run). Same validation as
 * stored templates; null = invalid. The template is never saved and gets a fixed id.
 */
export function inlineTemplate(doc: unknown): PromptTemplate | null {
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return null;
  const d = doc as Record<string, unknown>;
  if (!(FEATURES as readonly unknown[]).includes(d.feature)) return null;
  if (typeof d.system !== "string" || d.system.trim() === "" || d.system.length > MAX_FIELD_CHARS) return null;
  return {
    id: INLINE_ID,
    feature: d.feature as Feature,
    title: typeof d.title === "string" ? d.title.slice(0, MAX_TITLE) : "Test run",
    description: "",
    system: d.system,
    ...v2Fields(d),
  };
}

/**
 * Reads published org/project prompt templates from ADO Extension Data via
 * REST with the user's own token (same pattern as AdoToggleReader).
 * Writing (create/edit/delete/hide) happens elsewhere in the extension. The exact list endpoint shape (raw array versus
 * {count,value}) is verified live against ADO Services/Server, like the other
 * Extension Management Data URLs in this codebase.
 */
export class PromptTemplateReader {
  constructor(private readonly deps: PromptTemplateReaderDeps) {}

  /** Extension Data lives on the caller's org at extmgmt.dev.azure.com, under the calling extension. */
  private baseUrl(caller: SettingsCaller): string {
    const { publisherId } = this.deps;
    const extensionId = caller.extensionId ?? this.deps.extensionId;
    return (
      `${caller.ado.extmgmt}/_apis/ExtensionManagement/InstalledExtensions/` +
      `${publisherId}/${extensionId}/Data/Scopes/Default/Current/Collections`
    );
  }

  // Prompt templates are a nice-to-have for the completion call — a read problem
  // (bad response status, unexpected response shape) degrades to an empty list instead
  // of making all of /ai/complete fail for every user.
  private async listDocuments(collection: string, caller: SettingsCaller): Promise<Record<string, unknown>[]> {
    try {
      const api = this.deps.apiVersion ?? ADO_API_VERSION_EXTENSION_DATA;
      const url = `${this.baseUrl(caller)}/${collection}/Documents?api-version=${api}`;
      const res = await adoFetch(this.deps.fetchFn, url, { headers: { Authorization: `Bearer ${caller.token}` } });
      if (res.status === 404) return [];
      if (!res.ok) return [];
      const body: unknown = await res.json();
      // The list response can be a raw array or ADO's usual
      // {count,value} convention — the exact shape is verified live.
      if (Array.isArray(body)) return body as Record<string, unknown>[];
      const value = (body as { value?: unknown }).value;
      return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
    } catch {
      return [];
    }
  }

  private async readDoc<T>(docId: string, caller: SettingsCaller): Promise<T | undefined> {
    try {
      const api = this.deps.apiVersion ?? ADO_API_VERSION_EXTENSION_DATA;
      const url =
        `${this.baseUrl(caller)}/${SETTINGS_COLLECTION}/Documents/` +
        `${encodeURIComponent(docId)}?api-version=${api}`;
      const res = await adoFetch(this.deps.fetchFn, url, { headers: { Authorization: `Bearer ${caller.token}` } });
      if (!res.ok) return undefined;
      return (await res.json()) as T;
    } catch {
      return undefined;
    }
  }

  private toTemplate(doc: Record<string, unknown>, id: string): PromptTemplate {
    return {
      id,
      feature: doc.feature as Feature,
      title: String(doc.title ?? ""),
      description: String(doc.description ?? ""),
      system: String(doc.system ?? ""),
      ...v2Fields(doc),
    };
  }

  async listResolvedTemplates(
    projectId: string,
    caller: SettingsCaller,
  ): Promise<{ org: PromptTemplate[]; project: PromptTemplate[] }> {
    const [orgDocs, projectDocs, hidden] = await Promise.all([
      this.listDocuments(ORG_COLLECTION, caller),
      this.listDocuments(PROJECT_COLLECTION, caller),
      this.readDoc<{ hiddenIds?: string[] }>(`hidden-org-templates:${projectId}`, caller),
    ]);
    const hiddenIds = new Set(hidden?.hiddenIds ?? []);

    const org = orgDocs
      .map((doc) => this.toTemplate(doc, String(doc.id).slice(ORG_PREFIX.length)))
      .filter((t) => !hiddenIds.has(t.id));

    const projectPrefix = `${ORG_PREFIX}${projectId}:`;
    const project = projectDocs
      .filter((doc) => String(doc.id).startsWith(projectPrefix))
      .map((doc) => this.toTemplate(doc, String(doc.id).slice(projectPrefix.length)));

    return { org, project };
  }
}
