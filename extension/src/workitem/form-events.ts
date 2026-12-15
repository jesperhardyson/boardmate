import { useEffect, useRef, useState } from "preact/hooks";
import * as SDK from "azure-devops-extension-sdk";

/** The part of the SDK we need — injectable for tests. */
export interface FormEventsSdk {
  getContributionId(): string;
  register(instanceId: string, instance: () => Record<string, (args: unknown) => void>): void;
}

export type FormEventType = "loaded" | "unloaded" | "saved" | "refreshed" | "reset";
export interface FormEvent {
  type: FormEventType;
  id: number | undefined;
}

export interface FormSession {
  /** Incremented when the work item's data needs to be re-read. */
  revision: number;
  /** True from when ADO starts switching work items until the new one has loaded — don't show the previous work item's UI then. */
  stale: boolean;
}

export interface FormEvents {
  /** Called after the SDK handshake (the contribution id only exists then). */
  ensureRegistered(): void;
  subscribe(listener: (event: FormEvent) => void): () => void;
  /**
   * @param loadedId id of the work item the panel currently shows (null = nothing loaded yet).
   * @param loadedRevision the revision that work item was read for (the panel's last finished read). Omitted: a
   *   changed id counts as a finished read, and a read in flight isn't tracked (A → B → A can show B's late read).
   */
  useFormSession(loadedId: number | null, loadedRevision?: number): FormSession;
}

function eventId(args: unknown): number | undefined {
  const id = (args as { id?: unknown } | null)?.id;
  return typeof id === "number" ? id : undefined;
}

/**
 * ADO reuses the work item form's contribution iframes when the user
 * steps between work items (for example in the triage view for a query or backlog) and
 * announces it via onUnloaded/onLoaded. Without a listener the panel would keep
 * showing — and running prompts against — the work item it first loaded for. With
 * the listener the iframe can keep what doesn't depend on the work item (settings,
 * templates) and only re-read what does.
 */
export function createFormEvents(sdk: FormEventsSdk): FormEvents {
  const listeners = new Set<(event: FormEvent) => void>();
  let registered = false;
  const handler = (type: FormEventType) => (args: unknown) => {
    const event = { type, id: eventId(args) };
    listeners.forEach((l) => l(event));
  };

  const events: FormEvents = {
    ensureRegistered() {
      if (registered) return;
      registered = true;
      sdk.register(sdk.getContributionId(), () => ({
        onLoaded: handler("loaded"),
        onUnloaded: handler("unloaded"),
        onSaved: handler("saved"), // a newly created work item only gets its id when saved
        onRefreshed: handler("refreshed"),
        onReset: handler("reset"),
      }));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    useFormSession(loadedId, loadedRevision) {
      const [revision, setRevision] = useState(0);
      const [stale, setStale] = useState(false);
      // Refs: the subscriber below is set up once and must see the latest values.
      const revisionRef = useRef(0);
      const loadedRef = useRef({ id: loadedId, revision: loadedRevision });
      loadedRef.current = { id: loadedId, revision: loadedRevision };

      // The read for the latest revision has finished — the panel is current again. A read for an older
      // revision (the user stepped on before it was done) doesn't count; nor does an unchanged id alone
      // (an onLoaded without an id re-reads the same work item).
      useEffect(() => {
        if (loadedRevision === undefined || loadedRevision === revisionRef.current) setStale(false);
      }, [loadedId, loadedRevision]);

      useEffect(
        () =>
          events.subscribe(({ type, id }) => {
            if (type === "unloaded") {
              // The form service already points at the next work item: reads and
              // writes from the previous work item's UI would go to the wrong place.
              setStale(true);
              return;
            }
            const shown = loadedRef.current;
            const inFlight = shown.revision !== undefined && shown.revision !== revisionRef.current;
            if (type === "loaded" && id !== undefined && id === shown.id && !inFlight) {
              setStale(false); // the same work item that's already shown, and no read in flight — no reload
              return;
            }
            // Otherwise a new read: also when a read is still in flight (A → B → A), whose result belongs
            // to another work item than the form now shows — the bump discards it.
            if (type === "loaded") setStale(true);
            revisionRef.current += 1;
            setRevision(revisionRef.current);
          }),
        [],
      );
      return { revision, stale };
    },
  };
  return events;
}

export const formEvents = createFormEvents(SDK as unknown as FormEventsSdk);
