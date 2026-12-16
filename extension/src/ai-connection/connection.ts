import { AI_PROVIDER_PRESETS, type AiProviderKind } from "@boardmate/shared/src/ai-provider";

// Which AI service this user's content goes to, and with which key. Nothing here is a secret from the user: a key in the
// browser can be read by that user. The README's "How AI is reached" describes the modes.

export interface ConnectionFields {
  provider: AiProviderKind;
  model: string;
  apiKey: string;
  baseUrl: string;
  auth: "bearer" | "api-key";
}

export type KeyConnection = ConnectionFields & { source: "personal" | "shared" };

/** What may be shown or kept in component state about a connection: never the key, only whether there is one. */
export type ConnectionView = Pick<KeyConnection, "source" | "provider" | "model" | "baseUrl"> & { hasKey: boolean };

export function viewOf(c: KeyConnection): ConnectionView {
  return { source: c.source, provider: c.provider, model: c.model, baseUrl: c.baseUrl, hasKey: c.apiKey !== "" };
}

export type ChangedField = "provider" | "model" | "key" | "address";

export type ResolvedConnection =
  | { kind: "ready"; connection: KeyConnection }
  | { kind: "needs-confirmation"; connection: KeyConnection; changed: ChangedField[]; firstTime: boolean }
  | { kind: "not-configured" };

/** What this user last confirmed about the shared setting. A hash only: the key itself is never stored here. */
export interface ConfirmedSetting {
  provider: string;
  model: string;
  keyHash: string;
  baseUrl: string;
}

/** The shared document's version from a read: null = it didn't exist. */
export type SharedVersion = string | number | null;

/** The version a stored document carries (ADO's __etag); null = no document. */
export function versionOf(doc: unknown): SharedVersion {
  const e = (doc as { __etag?: unknown } | null | undefined)?.__etag;
  return typeof e === "string" || typeof e === "number" ? e : null;
}

/** The shared setting was changed by someone else since it was read. */
export class SharedConflict extends Error {
  constructor() {
    super("The shared AI setting was changed by someone else.");
    this.name = "SharedConflict";
  }
}

export interface ConnectionStore {
  readPersonal(): Promise<unknown>;
  writePersonal(value: object): Promise<void>;
  clearPersonal(): Promise<void>;
  readShared(): Promise<unknown>;
  /**
   * Anyone can write the shared document, so a save sends the version from the caller's read (`expected`): a change
   * by someone else since then throws SharedConflict instead of being overwritten. Gives the new version. Without
   * `expected` (a caller that never read it) the save replaces whatever is there.
   */
  writeShared(value: object, expected?: SharedVersion): Promise<SharedVersion | void>;
  clearShared(): Promise<void>;
  readConfirmed(): Promise<ConfirmedSetting | null>;
  confirm(connection: KeyConnection): Promise<void>;
}

/** Rule 2: anyone can write the shared document. It chooses a fixed address, or the organization's own server, whose
 * address every user sees in full and confirms again whenever it changes. */
const SHARED_PROVIDERS: readonly AiProviderKind[] = ["openai", "openrouter", "openai-compatible"];
/** Anthropic waits until it has been run live from the browser. */
const PERSONAL_PROVIDERS: readonly AiProviderKind[] = ["openai", "openrouter", "azure-openai", "openai-compatible"];

const MAX_MODEL = 200;
const MAX_KEY = 1000;

/** Only an OpenAI-compatible server may run without a key (a local model, or one the network already guards). */
export function keyOptional(provider: AiProviderKind): boolean {
  return provider === "openai-compatible";
}

function commonFields(raw: unknown, allowed: readonly AiProviderKind[]): Pick<ConnectionFields, "provider" | "model" | "apiKey"> | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { provider, model, apiKey } = raw as Record<string, unknown>;
  if (!allowed.includes(provider as AiProviderKind)) return null;
  if (typeof model !== "string" || !model.trim() || model.length > MAX_MODEL) return null;
  if (typeof apiKey !== "string" || apiKey.length > MAX_KEY) return null;
  if (!apiKey.trim() && !keyOptional(provider as AiProviderKind)) return null;
  return { provider: provider as AiProviderKind, model, apiKey: apiKey.trim() ? apiKey : "" };
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** https, or http to this computer only; no credentials, query or fragment; a trailing slash is removed. */
export function cleanAddress(raw: unknown): string | null {
  // URL drops an empty query or fragment ("…/v1?"), so the raw text is checked too.
  if (typeof raw !== "string" || /[?#]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    const secure = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.has(url.hostname));
    if (!secure || url.username || url.password || url.search || url.hash) return null;
    return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** The host of an address, to name your own server; an address that can't be parsed is shown as it is. */
export function hostOf(address: string): string {
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
}

/** The address a document chooses: its own for a provider with an editable address, else the provider's fixed one. */
function addressFor(provider: AiProviderKind, raw: unknown): string | null {
  const preset = AI_PROVIDER_PRESETS[provider];
  return preset.baseUrlEditable ? cleanAddress((raw as { baseUrl?: unknown }).baseUrl) : (preset.defaultBaseUrl ?? null);
}

/** A shared document as a connection, or null. A fixed provider ignores any address in the document. */
export function parseSharedConnection(raw: unknown): ConnectionFields | null {
  const fields = commonFields(raw, SHARED_PROVIDERS);
  if (!fields) return null;
  const baseUrl = addressFor(fields.provider, raw);
  return baseUrl ? { ...fields, baseUrl, auth: AI_PROVIDER_PRESETS[fields.provider].auth } : null;
}

/** The user's own document as a connection, or null. */
export function parsePersonalConnection(raw: unknown): ConnectionFields | null {
  const fields = commonFields(raw, PERSONAL_PROVIDERS);
  if (!fields) return null;
  const baseUrl = addressFor(fields.provider, raw);
  return baseUrl ? { ...fields, baseUrl, auth: AI_PROVIDER_PRESETS[fields.provider].auth } : null;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function keyHash(apiKey: string): Promise<string> {
  return sha256(apiKey);
}

/** The shared setting goes first and must match what this user last confirmed; a personal key is used only without one. Read errors throw. */
export async function resolveConnection(store: ConnectionStore): Promise<ResolvedConnection> {
  // The organization's shared setting comes first: once it is saved, a personal key is not used. If it can't be read,
  // nothing is used (the caller shows the read error), since a personal key might go around the organization's choice.
  const shared = parseSharedConnection(await store.readShared());
  if (!shared) {
    const personal = parsePersonalConnection(await store.readPersonal());
    return personal ? { kind: "ready", connection: { ...personal, source: "personal" } } : { kind: "not-configured" };
  }
  const connection: KeyConnection = { ...shared, source: "shared" };

  const confirmed = await store.readConfirmed();
  const hash = await keyHash(shared.apiKey);
  const changed: ChangedField[] = [];
  if (confirmed?.provider !== shared.provider) changed.push("provider");
  if (confirmed?.model !== shared.model) changed.push("model");
  if (confirmed?.keyHash !== hash) changed.push("key");
  if (confirmed?.baseUrl !== shared.baseUrl) changed.push("address");
  return changed.length ? { kind: "needs-confirmation", connection, changed, firstTime: confirmed === null } : { kind: "ready", connection };
}
