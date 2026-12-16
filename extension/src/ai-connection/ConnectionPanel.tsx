import { useEffect, useRef, useState } from "preact/hooks";
import { AI_PROVIDER_PRESETS, type AiProviderKind } from "@boardmate/shared/src/ai-provider";
import { CONNECTION as T } from "../i18n/en-connection";
import { cleanAddress, keyOptional, parsePersonalConnection, parseSharedConnection, SharedConflict, versionOf, type ConnectionStore, type SharedVersion } from "./connection";
import "./connection.css";

// Where a key is saved. The key input is uncontrolled: the key is read from the DOM on Save and never put in state.
// It stays in the field when a save fails and is cleared when it succeeds. A saved key is never shown again.

type Mode = "personal" | "shared";
/** What the panel knows about a saved setting: never the key, only whether one is saved. The address isn't secret. */
type Saved = { provider: AiProviderKind; model: string; baseUrl: string; hasKey: boolean } | null;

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
  const [message, setMessage] = useState<{ role: "status" | "alert"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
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

  async function save() {
    const model = modelRef.current?.value.trim() ?? "";
    const typedKey = keyRef.current?.value.trim() ?? "";
    const baseUrl = addressRef.current?.value.trim() ?? "";
    setBusy(true);
    setMessage(null);
    try {
      const apiKey = typedKey || (await keptKey(baseUrl));
      if (apiKey === null) return setMessage({ role: "alert", text: T.keyAgain });
      const value = { provider, model, apiKey, ...(editable ? { baseUrl } : {}) };
      const parsed = mode === "shared" ? parseSharedConnection(value) : parsePersonalConnection(value);
      if (!parsed) return setMessage({ role: "alert", text: T.invalid });
      if (mode === "shared") version.current = (await store.writeShared(value, version.current)) ?? null;
      else await store.writePersonal(value);
      if (keyRef.current) keyRef.current.value = "";
      onSaved({ provider, model, baseUrl: parsed.baseUrl, hasKey: value.apiKey !== "" });
      setMessage({ role: "status", text: T.didSave });
    } catch (e) {
      setMessage({ role: "alert", text: e instanceof SharedConflict ? T.conflict : T.saveFailed });
    } finally {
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
        <select id="aic-provider" value={provider} onChange={(e) => setProvider(e.currentTarget.value as AiProviderKind)}>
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

export default ConnectionPanel;
