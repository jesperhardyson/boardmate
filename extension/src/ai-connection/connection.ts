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

export type ChangedField = "provider" | "model" | "key";

export type ResolvedConnection =
  | { kind: "ready"; connection: KeyConnection }
  | { kind: "needs-confirmation"; connection: KeyConnection; changed: ChangedField[]; firstTime: boolean }
  | { kind: "not-configured" };

/** What this user last confirmed about the shared setting. Hashes only: the key itself is never stored here. */
export interface ConfirmedSetting {
  provider: string;
  model: string;
  keyHash: string;
}

export interface ConnectionStore {
  readPersonal(): Promise<unknown>;
  writePersonal(value: object): Promise<void>;
  clearPersonal(): Promise<void>;
  readShared(): Promise<unknown>;
  writeShared(value: object): Promise<void>;
  clearShared(): Promise<void>;
  readConfirmed(): Promise<ConfirmedSetting | null>;
  confirm(connection: KeyConnection): Promise<void>;
}

/** Rule 2: anyone can write the shared document, so it can only choose between fixed addresses. */
const SHARED_PROVIDERS: readonly AiProviderKind[] = ["openai", "openrouter"];
/** Anthropic waits until it has been run live from the browser. */
const PERSONAL_PROVIDERS: readonly AiProviderKind[] = ["openai", "openrouter", "azure-openai", "openai-compatible"];

const MAX_MODEL = 200;
const MAX_KEY = 1000;

function commonFields(raw: unknown, allowed: readonly AiProviderKind[]): Pick<ConnectionFields, "provider" | "model" | "apiKey"> | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { provider, model, apiKey } = raw as Record<string, unknown>;
  if (!allowed.includes(provider as AiProviderKind)) return null;
  if (typeof model !== "string" || !model.trim() || model.length > MAX_MODEL) return null;
  if (typeof apiKey !== "string" || !apiKey.trim() || apiKey.length > MAX_KEY) return null;
  return { provider: provider as AiProviderKind, model, apiKey };
}

/** A shared document as a connection, or null. Any address in the document is ignored. */
export function parseSharedConnection(raw: unknown): ConnectionFields | null {
  const fields = commonFields(raw, SHARED_PROVIDERS);
  if (!fields) return null;
  const preset = AI_PROVIDER_PRESETS[fields.provider];
  if (!preset.defaultBaseUrl) return null;
  return { ...fields, baseUrl: preset.defaultBaseUrl, auth: preset.auth };
}

/** https only, with no credentials, query or fragment; a trailing slash is removed. */
function cleanAddress(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** The user's own document as a connection, or null. Only here can a user choose their own address. */
export function parsePersonalConnection(raw: unknown): ConnectionFields | null {
  const fields = commonFields(raw, PERSONAL_PROVIDERS);
  if (!fields) return null;
  const preset = AI_PROVIDER_PRESETS[fields.provider];
  const baseUrl = preset.baseUrlEditable ? cleanAddress((raw as { baseUrl?: unknown }).baseUrl) : (preset.defaultBaseUrl ?? null);
  return baseUrl ? { ...fields, baseUrl, auth: preset.auth } : null;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The whole setting as one value. JSON keeps "a"+"bc" and "ab"+"c" apart. */
export function fingerprint(c: { provider: string; model: string; apiKey: string }): Promise<string> {
  return sha256(JSON.stringify([c.provider, c.model, c.apiKey]));
}

export function keyHash(apiKey: string): Promise<string> {
  return sha256(apiKey);
}

/** Personal goes first and is never confirmed; a shared setting must match what this user last confirmed. Read errors throw. */
export async function resolveConnection(store: ConnectionStore): Promise<ResolvedConnection> {
  const personal = parsePersonalConnection(await store.readPersonal());
  if (personal) return { kind: "ready", connection: { ...personal, source: "personal" } };

  const shared = parseSharedConnection(await store.readShared());
  if (!shared) return { kind: "not-configured" };
  const connection: KeyConnection = { ...shared, source: "shared" };

  const confirmed = await store.readConfirmed();
  const hash = await keyHash(shared.apiKey);
  const changed: ChangedField[] = [];
  if (confirmed?.provider !== shared.provider) changed.push("provider");
  if (confirmed?.model !== shared.model) changed.push("model");
  if (confirmed?.keyHash !== hash) changed.push("key");
  return changed.length ? { kind: "needs-confirmation", connection, changed, firstTime: confirmed === null } : { kind: "ready", connection };
}
