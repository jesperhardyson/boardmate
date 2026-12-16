import { useEffect, useRef, useState } from "preact/hooks";
import { AI_PROVIDER_PRESETS, type AiProviderKind } from "@boardmate/shared/src/ai-provider";
import { CONNECTION as T } from "../i18n/en-connection";
import { CONNECTION_TEST as TT } from "../i18n/en-connection-test";
import { cleanAddress, keyOptional, parsePersonalConnection, parseSharedConnection, SharedConflict, versionOf, type ConnectionFields, type ConnectionStore, type SharedVersion } from "./connection";
import { testConnection, type TestResult } from "./connection-test";
import "./connection.css";

// Where a key is saved. The key input is uncontrolled: the key is read from the DOM on Save and Test and never put in
// state. It stays in the field when a save fails or after a test, and is cleared when a save succeeds. A saved key is
// never shown again.

type Mode = "personal" | "shared";
/** What the panel knows about a saved setting: never the key, only whether one is saved. The address isn't secret. */
type Saved = { provider: AiProviderKind; model: string; baseUrl: string; hasKey: boolean } | null;
type Message = { role: "status" | "alert"; text: string };

const PROVIDERS: Record<Mode, AiProviderKind[]> = {
  personal: ["openrouter", "openai", "azure-openai", "openai-compatible"],
  shared: ["openrouter", "openai", "openai-compatible"],
};

export interface ConnectionPanelProps {
  store: ConnectionStore;
  modes?: Mode[];
  /** After a setting was saved or removed (for example to refresh a summary of the AI setup). */
  onSaved?: () => void;
}

export function ConnectionPanel({ store, modes = ["personal", "shared"], onSaved }: ConnectionPanelProps) {
  const [saved, setSaved] = useState<Record<Mode, Saved> | null>(null);
  // The shared document's version from this panel's read, sent with a save so someone else's change isn't overwritten.
  const sharedVersion = useRef<SharedVersion>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [mode, setMode] = useState<Mode>(modes[0] ?? "personal");

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [personal, shared] = await Promise.all([
          modes.includes("personal") ? store.readPersonal() : null,
          modes.includes("shared") ? store.readShared() : null,
        ]);
        const brief = (c: { provider: AiProviderKind; model: string; apiKey: string; baseUrl: string } | null): Saved =>
          c ? { provider: c.provider, model: c.model, baseUrl: c.baseUrl, hasKey: c.apiKey !== "" } : null;
        const next = { personal: brief(parsePersonalConnection(personal)), shared: brief(parseSharedConnection(shared)) };
        if (!live) return;
        sharedVersion.current = versionOf(shared);
        setSaved(next);
        if (next.shared && !next.personal && modes.includes("shared")) setMode("shared");
      } catch {
        if (live) setReadFailed(true);
      }
    })();
    return () => {
      live = false;
    };
    // Reads once per panel: the modes don't change while it's open.
  }, [store]);

  if (readFailed) return <p className="chat-error" role="alert">{T.readFailed}</p>;
  if (!saved) return <p className="ps-muted">…</p>;

  return (
    <div>
      <h2>{modes.length > 1 ? T.title : T.personalTitle}</h2>
      <p className="ps-muted">{modes.length > 1 ? T.intro : T.personalIntro}</p>
      {modes.length > 1 && (
        <div className="aic-modes" role="radiogroup" aria-label={T.title}>
          {modes.map((m) => (
            <label key={m} className={`aic-mode${mode === m ? " is-on" : ""}`}>
              <input type="radio" name="aic-mode" checked={mode === m} onChange={() => setMode(m)} />
              <span>
                <span className="aic-mode-name">{T.modes[m].name}</span>
                <span className="aic-mode-text">{T.modes[m].description}</span>
                <span className="aic-mode-text">{T.modes[m].setup}</span>
                <span className={`aic-mode-readers${m === "shared" ? " is-risk" : ""}`}>{T.modes[m].readers}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      <ModeForm
        key={mode}
        mode={mode}
        store={store}
        saved={saved[mode]}
        version={sharedVersion}
        onSaved={(s) => {
          setSaved({ ...saved, [mode]: s });
          onSaved?.();
        }}
      />
    </div>
  );
}

interface ModeFormProps {
  mode: Mode;
  store: ConnectionStore;
  saved: Saved;
  /** The shared document's version from the panel's read (updated after this panel's own saves). */
  version: { current: SharedVersion };
  onSaved: (s: Saved) => void;
}

function ModeForm({ mode, store, saved, version, onSaved }: ModeFormProps) {
  const [provider, setProvider] = useState<AiProviderKind>(saved?.provider ?? "openrouter");
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  // A second click on Test before the button is disabled sends nothing.
  const testing = useRef(false);
  const modelRef = useRef<HTMLInputElement>(null);
  const keyRef = useRef<HTMLInputElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const editable = AI_PROVIDER_PRESETS[provider].baseUrlEditable;

  /** A blank key field keeps the key already saved for this provider and address, as the hint says. "Remove key"
   * removes it. A saved key never goes to a new address on its own: null means the key must be entered again. */
  async function keptKey(baseUrl: string): Promise<string | null> {
    if (saved?.provider !== provider) return "";
    const stored = await (mode === "shared" ? store.readShared() : store.readPersonal());
    const { provider: storedProvider, apiKey: storedKey, baseUrl: storedAddress } = (typeof stored === "object" && stored !== null ? stored : {}) as Record<string, unknown>;
    if (storedProvider !== provider || typeof storedKey !== "string" || !storedKey) return "";
    // A fixed provider's address is fixed, so the provider is enough. An address that can't be used fails the save anyway.
    if (!editable) return storedKey;
    const typed = cleanAddress(baseUrl);
    if (!typed) return "";
    return typed === cleanAddress(storedAddress) ? storedKey : null;
  }

  /** The form as Save and Test use it, the key read from the field (or kept, see keptKey), or the message to show. */
  async function readForm(): Promise<{ value: { provider: AiProviderKind; model: string; apiKey: string; baseUrl?: string }; parsed: ConnectionFields } | string> {
    const model = modelRef.current?.value.trim() ?? "";
    const typedKey = keyRef.current?.value.trim() ?? "";
    const baseUrl = addressRef.current?.value.trim() ?? "";
    const apiKey = typedKey || (await keptKey(baseUrl));
    if (apiKey === null) return T.keyAgain;
    const value = { provider, model, apiKey, ...(editable ? { baseUrl } : {}) };
    const parsed = mode === "shared" ? parseSharedConnection(value) : parsePersonalConnection(value);
    return parsed ? { value, parsed } : T.invalid;
  }

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const form = await readForm();
      if (typeof form === "string") return setMessage({ role: "alert", text: form });
      const { value, parsed } = form;
      if (mode === "shared") version.current = (await store.writeShared(value, version.current)) ?? null;
      else await store.writePersonal(value);
      if (keyRef.current) keyRef.current.value = "";
      onSaved({ provider, model: value.model, baseUrl: parsed.baseUrl, hasKey: value.apiKey !== "" });
      setMessage({ role: "status", text: T.didSave });
    } catch (e) {
      setMessage({ role: "alert", text: e instanceof SharedConflict ? T.conflict : T.saveFailed });
    } finally {
      setBusy(false);
    }
  }

  /** Tests what is in the form, saved or not, with the same key rule as Save. Nothing is saved; the key field is kept. */
  async function test() {
    if (testing.current) return;
    testing.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const form = await readForm();
      if (typeof form === "string") return setMessage({ role: "alert", text: form });
      const { parsed } = form;
      const result = await testConnection({ provider, baseUrl: parsed.baseUrl, model: parsed.model, apiKey: parsed.apiKey }, (input, init) => fetch(input, init));
      setMessage(testMessage(result, provider, parsed.model, parsed.apiKey !== ""));
    } catch {
      setMessage({ role: "alert", text: TT.tested.failed });
    } finally {
      testing.current = false;
      setBusy(false);
    }
  }

  async function remove() {
    const hadKey = saved?.hasKey ?? false;
    setBusy(true);
    setMessage(null);
    try {
      await (mode === "shared" ? store.clearShared() : store.clearPersonal());
      if (mode === "shared") version.current = null;
      onSaved(null);
      setMessage({ role: "status", text: hadKey ? T.didRemove : T.didRemoveSetting });
    } catch {
      setMessage({ role: "alert", text: T.removeFailed });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="aic-form">
      {mode === "shared" && <p className="dt-note dt-warning" role="note">{T.risk}</p>}
      <div className="dt-field">
        <label htmlFor="aic-provider">{T.provider}</label>
        <select id="aic-provider" value={provider} onChange={(e) => {
            setProvider(e.currentTarget.value as AiProviderKind);
            // The last test's or save's result was about the other provider.
            setMessage(null);
          }}>
          {PROVIDERS[mode].map((p) => <option key={p} value={p}>{T.providers[p]}</option>)}
        </select>
      </div>
      {editable && (
        <div className="dt-field">
          <label htmlFor="aic-address">{T.address}</label>
          <input id="aic-address" ref={addressRef} defaultValue={saved?.provider === provider ? saved.baseUrl : ""} autoComplete="off" spellCheck={false} />
        </div>
      )}
      <div className="dt-field">
        <label htmlFor="aic-model">{T.model}</label>
        <input id="aic-model" ref={modelRef} defaultValue={saved?.model ?? AI_PROVIDER_PRESETS[provider].recommendedModel ?? ""} autoComplete="off" spellCheck={false} />
      </div>
      <div className="dt-field">
        <label htmlFor="aic-key">{keyOptional(provider) ? T.apiKeyOptional : T.apiKey}</label>
        <input id="aic-key" ref={keyRef} type="password" autoComplete="off" spellCheck={false} />
        {saved?.hasKey && <span className="dt-hint">{T.saved}</span>}
      </div>
      <div className="aic-actions">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>{T.save}</button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => void test()}>{TT.test}</button>
        {saved && (
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => void remove()}>
            {saved.hasKey ? T.remove : T.removeSetting}
          </button>
        )}
      </div>
      {mode === "shared" && <p className="ps-muted">{T.note}</p>}
      {message && <p className={message.role === "alert" ? "chat-error" : "ps-muted"} role={message.role}>{message.text}</p>}
    </div>
  );
}

/** One message for a test result. The "allow this origin" hint only for an OpenAI-compatible server, whose settings the
 * organization controls. */
function testMessage(r: TestResult, provider: AiProviderKind, model: string, sentKey: boolean): Message {
  const t = TT.tested;
  switch (r.kind) {
    case "ok":
      return { role: "status", text: r.modelListed === false ? t.modelNotListed.replace("{model}", () => model) : t.ok };
    case "blocked": {
      const parts: string[] = [t.blocked];
      if (provider === "openai-compatible") parts.push(t.allowOrigin.replace("{origin}", () => location.origin));
      if (r.privateTarget) parts.push(t.privateNetwork);
      return { role: "alert", text: parts.join(" ") };
    }
    case "keyRefused":
      return { role: "alert", text: sentKey ? t.keyRefused[r.status] : t.needsKey };
    case "notFound":
      return { role: "alert", text: t.notFound };
    case "timeout":
      return { role: "alert", text: t.timeout };
    case "status":
      return { role: "alert", text: t.status.replace("{status}", String(r.status)) };
  }
}

export default ConnectionPanel;
