import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { CONNECTION as T } from "../i18n/en-connection";
import { ConfirmCard } from "./ConfirmCard";
import { ConnectionPanel } from "./ConnectionPanel";
import { hostOf, resolveConnection, type ConnectionStore, type KeyConnection, type ResolvedConnection } from "./connection";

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

export { hostOf };

export function ConnectionGate({ store, onCancel, children }: ConnectionGateProps) {
  const [state, setState] = useState<ResolvedConnection | "failed" | null>(null);
  const [changingKey, setChangingKey] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [confirming, setConfirming] = useState(false);
  // Only the latest load counts: an older one that answers late must not put back an older connection.
  const loads = useRef(0);
  // A ref as well as state: a second click can come before the button re-renders as disabled.
  const confirmingNow = useRef(false);

  // The feature restarts in the same render as the new connection, so it never starts again with the old key.
  const load = useCallback(() => {
    const mine = ++loads.current;
    const done = () => {
      confirmingNow.current = false;
      setConfirming(false);
    };
    resolveConnection(store).then(
      (next) => {
        if (mine !== loads.current) return;
        done();
        setState(next);
        setChangingKey(false);
        setGeneration((g) => g + 1);
      },
      () => {
        if (mine !== loads.current) return;
        done();
        setState("failed");
      },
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
    // A function, so a "$" in a host is shown as it is and not read as a replacement pattern.
    const sentWith = (apiKey ? T.sentWith[source] : T.sentWith.noKey[source]).replace("{provider}", () => target);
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
      busy={confirming}
      onConfirm={() => {
        if (confirmingNow.current) return;
        confirmingNow.current = true;
        setConfirming(true);
        store.confirm(state.connection).then(load, () => {
          confirmingNow.current = false;
          setConfirming(false);
          setState("failed");
        });
      }}
    />
  );
}
