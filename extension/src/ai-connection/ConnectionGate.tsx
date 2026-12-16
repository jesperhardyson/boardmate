import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { CONNECTION as T } from "../i18n/en-connection";
import { ConfirmCard } from "./ConfirmCard";
import { ConnectionPanel } from "./ConnectionPanel";
import { hostOf, resolveConnection, viewOf, type ChangedField, type ConnectionStore, type ConnectionView, type KeyConnection } from "./connection";

// Stands in front of an AI feature: the feature only starts with a connection this user has accepted.

export interface ConnectionGateProps {
  store: ConnectionStore;
  onCancel: () => void;
  children: (connection: KeyConnection) => ComponentChildren;
  /** For a page with no margin of its own (the hub): the gate's screens get the page's margin and a readable width. */
  framed?: boolean;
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

/** The gate's state: what may be shown (rule 1: never the key, which stays in a ref). */
type GateState =
  | { kind: "ready"; view: ConnectionView }
  | { kind: "needs-confirmation"; view: ConnectionView; changed: ChangedField[]; firstTime: boolean }
  | { kind: "not-configured" };

export function ConnectionGate({ store, onCancel, children, framed = false }: ConnectionGateProps) {
  const [state, setState] = useState<GateState | "failed" | null>(null);
  // The connection with its key: in a ref, never in component state (rule 1). Set in the same step as the state.
  const connection = useRef<KeyConnection | null>(null);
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
        connection.current = next.kind === "not-configured" ? null : next.connection;
        setState(
          next.kind === "ready"
            ? { kind: "ready", view: viewOf(next.connection) }
            : next.kind === "needs-confirmation"
              ? { kind: "needs-confirmation", view: viewOf(next.connection), changed: next.changed, firstTime: next.firstTime }
              : { kind: "not-configured" },
        );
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

  // The gate's own screens; the feature itself keeps its own layout.
  const frame = (node: JSX.Element) => (framed ? <div className="aic-frame">{node}</div> : node);

  if (state === null) return frame(<p className="ps-muted">…</p>);
  if (state === "failed") return frame(<p className="chat-error" role="alert">{T.readFailed}</p>);
  if (state.kind === "ready") {
    // Rule 7: the user always sees where content goes.
    const { source, provider, baseUrl, hasKey } = state.view;
    // Your own server is named by its host, since "OpenAI-compatible service" says nothing about where content goes.
    const target = provider === "openai-compatible" ? hostOf(baseUrl) : T.providers[provider];
    // A function, so a "$" in a host is shown as it is and not read as a replacement pattern.
    const sentWith = (hasKey ? T.sentWith[source] : T.sentWith.noKey[source]).replace("{provider}", () => target);
    return (
      <>
        {changingKey &&
          frame(
            <>
              <ConnectionPanel store={panelStore} modes={["personal"]} />
              <div className="aic-actions">
                <button type="button" className="btn-ghost" onClick={() => setChangingKey(false)}>{T.back}</button>
              </div>
            </>,
          )}
        {/* Hidden, not removed: a feature that starts when it mounts must not send again when the user goes back. */}
        <div className="aic-feature" hidden={changingKey}>
          <div className={framed ? "aic-sent aic-frame-bar" : "aic-sent"}>
            <p className="ps-muted">{sentWith}</p>
            {source === "personal" && <button type="button" className="btn-ghost" onClick={() => setChangingKey(true)}>{T.changeKey}</button>}
          </div>
          <Generation key={generation}>{connection.current && children(connection.current)}</Generation>
        </div>
      </>
    );
  }
  if (state.kind === "not-configured") return frame(<ConnectionPanel store={panelStore} modes={["personal"]} />);
  return frame(
    <ConfirmCard
      connection={state.view}
      changed={state.changed}
      firstTime={state.firstTime}
      onCancel={onCancel}
      busy={confirming}
      onConfirm={() => {
        if (confirmingNow.current) return;
        const accepted = connection.current;
        if (!accepted) return;
        confirmingNow.current = true;
        setConfirming(true);
        store.confirm(accepted).then(load, () => {
          confirmingNow.current = false;
          setConfirming(false);
          setState("failed");
        });
      }}
    />,
  );
}
