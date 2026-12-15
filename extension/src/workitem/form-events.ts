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
  /** @param loadedId id of the work item the panel currently shows (null = nothing loaded yet). */
  useFormSession(loadedId: number | null): FormSession;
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
    useFormSession(loadedId) {
      const [revision, setRevision] = useState(0);
      const [stale, setStale] = useState(false);
      const loadedRef = useRef(loadedId);
      loadedRef.current = loadedId;

      // A new work item has finished loading — the panel is current again.
      useEffect(() => setStale(false), [loadedId]);

      useEffect(
        () =>
          events.subscribe(({ type, id }) => {
            if (type === "unloaded") {
              // The form service already points at the next work item: reads and
              // writes from the previous work item's UI would go to the wrong place.
              setStale(true);
              return;
            }
            if (type === "loaded" && id !== undefined && id === loadedRef.current) {
              setStale(false); // the same work item that's already shown — no reload
              return;
            }
            if (type === "loaded") setStale(true);
            setRevision((r) => r + 1);
          }),
        [],
      );
      return { revision, stale };
    },
  };
  return events;
}

export const formEvents = createFormEvents(SDK as unknown as FormEventsSdk);
