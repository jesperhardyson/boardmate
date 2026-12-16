// Tests an AI connection from the panel's form before it is saved: a small request or two to the address in the form, and
// a typed result. Nothing is stored. Part of the panel's chunk (a chunk of its own split esbuild's runtime helpers into
// workitem's initial script).
import { AI_PROVIDER_PRESETS, type AiProviderKind } from "@boardmate/shared/src/ai-provider";
import { aiKeyHeaders, fetchWithoutRedirect } from "@boardmate/shared/src/ai/openai-compatible";

export interface TestInput {
  provider: AiProviderKind;
  baseUrl: string;
  model: string;
  /** "" = no key header is sent. */
  apiKey: string;
}

export type TestResult =
  /** modelListed only when /models answered with a list. */
  | { kind: "ok"; modelListed?: boolean }
  /** The request threw: CORS, private network access, a redirect, DNS. */
  | { kind: "blocked"; privateTarget: boolean }
  | { kind: "keyRefused"; status: 401 | 403 }
  | { kind: "notFound" }
  | { kind: "timeout" }
  | { kind: "status"; status: number };

const DEFAULT_TIMEOUT_MS = 15_000;

/** Tests the connection. Never throws; the key never goes into the result. */
export async function testConnection(input: TestInput, fetchFn: typeof fetch, timeoutMs: number = DEFAULT_TIMEOUT_MS): Promise<TestResult> {
  const preset = AI_PROVIDER_PRESETS[input.provider];
  const base = input.baseUrl.replace(/\/+$/, "");
  const headers = aiKeyHeaders(input.apiKey, preset.auth, input.provider);
  let signal: AbortSignal | undefined;
  // Every request: no redirect is followed (fetchWithoutRedirect), and its own time limit.
  const send = (path: string, init: RequestInit): Promise<Response> => {
    signal = AbortSignal.timeout(timeoutMs);
    return fetchWithoutRedirect(fetchFn, `${base}${path}`, { ...init, signal });
  };

  try {
    if (input.provider === "openrouter") {
      // OpenRouter's /models is a public catalog that answers 200 to any key: /key needs a valid key (401 otherwise).
      const key = await send("/key", { method: "GET", headers });
      discard(key);
      if (!key.ok) return failure(key.status);
      // The key is proven; /models only adds the note on whether the model is listed.
      try {
        const res = await send("/models", { method: "GET", headers });
        if (!res.ok) {
          discard(res);
          return { kind: "ok" };
        }
        return { kind: "ok", ...(await modelListed(res, input.model)) };
      } catch {
        return { kind: "ok" };
      }
    }
    if (preset.supportsModelList) {
      const res = await send("/models", { method: "GET", headers });
      if (res.ok) {
        // A 2xx that isn't JSON (a proxy's or a web server's page) doesn't prove the AI server: ask the chat endpoint.
        const listed = await modelListed(res, input.model);
        if (listed) return { kind: "ok", ...listed };
      } else {
        discard(res);
        if (res.status !== 404 && res.status !== 405) return failure(res.status);
      }
    }
    // The features' request shape without tools: no token limit, which reasoning deployments (o-series, GPT-5) reject.
    const res = await send("/chat/completions", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ model: input.model, messages: [{ role: "user", content: "ping" }], stream: false }),
    });
    discard(res);
    return res.ok ? { kind: "ok" } : failure(res.status);
  } catch {
    if (signal?.aborted) return { kind: "timeout" };
    return { kind: "blocked", privateTarget: isPrivateTarget(input.baseUrl) };
  }
}

/** `{ modelListed }` when the body is a model list (`{ data: [{ id }] }`), `{}` for other JSON, null when it isn't JSON. */
async function modelListed(res: Response, model: string): Promise<{ modelListed?: boolean } | null> {
  let body: unknown;
  try {
    body = await res.json();
  } catch (e) {
    // Not JSON. Anything else (the time limit while reading) goes on to the caller's catch.
    if (e instanceof SyntaxError) return null;
    throw e;
  }
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return {};
  return { modelListed: data.some((m) => typeof m === "object" && m !== null && (m as { id?: unknown }).id === model) };
}

function failure(status: number): TestResult {
  if (status === 401 || status === 403) return { kind: "keyRefused", status };
  if (status === 404) return { kind: "notFound" };
  return { kind: "status", status };
}

/** The body isn't read: let the connection go. */
function discard(res: Response): void {
  void res.body?.cancel().catch(() => undefined);
}

/** localhost, 127.0.0.0/8, [::1], 10/8, 172.16/12, 192.168/16, 169.254/16, fc00::/7, fe80::/10 and *.local: an address the browser may block as a private network. */
export function isPrivateTarget(baseUrl: string): boolean {
  let host: string;
  try {
    host = new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (host === "localhost" || host === "[::1]" || host.endsWith(".local")) return true;
  // IPv6 unique local (fc00::/7) and link-local (fe80::/10); URL keeps IPv6 hosts in brackets.
  if (/^\[f[cd][0-9a-f]{0,2}:/.test(host) || /^\[fe[89ab][0-9a-f]?:/.test(host)) return true;
  const ip = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ip) return false;
  const [a, b] = [Number(ip[1]), Number(ip[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}
