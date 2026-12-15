import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { CONNECTION as T } from "../i18n/en-connection";
import { ConfirmCard } from "./ConfirmCard";
import { ConnectionPanel } from "./ConnectionPanel";
import { resolveConnection, type ConnectionStore, type KeyConnection, type ResolvedConnection } from "./connection";

// Stands in front of an AI feature: the feature only starts with a connection this user has accepted.

export interface ConnectionGateProps {
  store: ConnectionStore;
  onCancel: () => void;
  children: (connection: KeyConnection) => ComponentChildren;
}

/** Adds nothing to the page: a new key on it restarts the feature inside. */
function Generation({ children }: { children: ComponentChildren }) {
  return <>{children}</>;
}

/** Calls the panel's writes through, and tells the gate that something was saved. */
const notifying = (store: ConnectionStore, onSaved: () => void): ConnectionStore => ({
  ...store,
  writePersonal: async (value) => {
    await store.writePersonal(value);
    onSaved();
  },
  clearPersonal: async () => {
    await store.clearPersonal();
    onSaved();
  },
});

/** The host of an address for the ready line; an address that can't be parsed is shown as it is. */
export function hostOf(address: string): string {
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
}

export function ConnectionGate({ store, onCancel, children }: ConnectionGateProps) {
  const [state, setState] = useState<ResolvedConnection | "failed" | null>(null);
  const [changingKey, setChangingKey] = useState(false);
  const [generation, setGeneration] = useState(0);

  // The feature restarts in the same render as the new connection, so it never starts again with the old key.
  const load = useCallback(() => {
    resolveConnection(store).then(
      (next) => {
        setState(next);
        setChangingKey(false);
        setGeneration((g) => g + 1);
      },
      () => setState("failed"),
    );
  }, [store]);
  useEffect(load, [load]);
  // One wrapped store per store: a new object each render would make the panel read the store again.
  const panelStore = useMemo(() => notifying(store, load), [store, load]);

  if (state === null) return <p className="ps-muted">…</p>;
  if (state === "failed") return <p className="chat-error" role="alert">{T.readFailed}</p>;
  if (state.kind === "ready") {
    // Rule 7: the user always sees where content goes.
    const { source, provider, baseUrl, apiKey } = state.connection;
    // Your own server is named by its host, since "OpenAI-compatible service" says nothing about where content goes.
    const target = provider === "openai-compatible" ? hostOf(baseUrl) : T.providers[provider];
    const sentWith = (apiKey ? T.sentWith[source] : T.sentWith.noKey).replace("{provider}", target);
    return (
      <>
        {changingKey && (
          <>
            <ConnectionPanel store={panelStore} modes={["personal"]} />
            <div className="aic-actions">
              <button type="button" className="btn-ghost" onClick={() => setChangingKey(false)}>{T.back}</button>
            </div>
          </>
        )}
        {/* Hidden, not removed: a feature that starts when it mounts must not send again when the user goes back. */}
        <div className="aic-feature" hidden={changingKey}>
          <div className="aic-sent">
            <p className="ps-muted">{sentWith}</p>
            {source === "personal" && <button type="button" className="btn-ghost" onClick={() => setChangingKey(true)}>{T.changeKey}</button>}
          </div>
          <Generation key={generation}>{children(state.connection)}</Generation>
        </div>
      </>
    );
  }
  if (state.kind === "not-configured") return <ConnectionPanel store={panelStore} modes={["personal"]} />;
  return (
    <ConfirmCard
      connection={state.connection}
      changed={state.changed}
      firstTime={state.firstTime}
      onCancel={onCancel}
      onConfirm={() => {
        store.confirm(state.connection).then(load, () => setState("failed"));
      }}
    />
  );
}
