import type { CustomFieldProposal } from "@boardmate/shared/src/custom-fields";
import type { LinkProposal, NodeProposal, WorkItemRef } from "@boardmate/shared";
import type { ApprovedFieldChange, CurrentRead, RemoteFieldWriterDeps } from "../api/remote-field-writer";
import type { CreatedNode } from "../api/node-writer";
import { applyCustomField, applyFieldProposal, applyLink, remoteFieldAccess, remoteFieldReader } from "../api/remote-field-writer";
import { createNode } from "../api/node-writer";
import { t } from "../i18n/en-chat-lazy";

/**
 * The hub's ADO calls for the cards (the user's token). The address is fetched on every
 * call (host.ts caches it once it succeeds); if it's missing — ADO Server where the
 * location service gave none — "Couldn't determine …" is thrown and no
 * call is made. Never a guessed address (dev.azure.com) with the user's token.
 *
 * The read/write part (remote-field-writer) and the node writer ship with this
 * module's lazy chunk (hub/index.tsx loads it on the first read or
 * write, with the same error message on load errors). Separately they were
 * three small chunks; together ~0.7 KB smaller. Loading via lazyModule stays
 * so tests can inject writers: a load error gives "Reload the page and
 * try again" on the card, nothing is read or written, and the next call tries again.
 */
type Writer = Pick<
  typeof import("../api/remote-field-writer"),
  "applyFieldProposal" | "remoteFieldAccess" | "remoteFieldReader" | "applyCustomField" | "applyLink"
>;
/** The node writer (iterations/areas), with the same loading rules. */
type NodeWriter = Pick<typeof import("../api/node-writer"), "createNode">;

/** Loads a lazy part once (the promise is cached); a load error can be retried. */
function lazyModule<M>(load: () => Promise<M>): () => Promise<M> {
  let promise: Promise<M> | undefined;
  return () =>
    (promise ??= load().catch((e: unknown) => {
      // The original error is needed for debugging (e.g. ESM chunks in Server 2022's iframe).
      console.error("Boardmate: couldn't load a lazy part", e);
      promise = undefined; // the next call can try again
      throw new Error(t("chat.writerLoadFailed"));
    }));
}

export function adoHandlers(deps: {
  baseUrl: () => Promise<string | undefined>;
  projectId: string;
  getToken: () => Promise<string>;
  fetchFn?: typeof fetch;
  /** Loads the writer; injectable in tests. */
  loadWriter?: () => Promise<Writer>;
  /** Loads the node writer; injectable in tests. */
  loadNodeWriter?: () => Promise<NodeWriter>;
}): {
  onApproveProposal: (p: ApprovedFieldChange) => Promise<WorkItemRef | null>;
  onReadCurrent: (workItemId: number, field: string) => Promise<CurrentRead>;
  onApplyLink: (p: LinkProposal) => Promise<void>;
  onApplyCustomField: (p: CustomFieldProposal) => Promise<WorkItemRef | null>;
  onCreateNode: (p: NodeProposal, team: string | undefined, beforeSend: () => boolean) => Promise<CreatedNode>;
} {
  const writer = lazyModule(deps.loadWriter ?? (async () => ({ applyFieldProposal, remoteFieldAccess, remoteFieldReader, applyCustomField, applyLink })));
  const nodeWriter = lazyModule(deps.loadNodeWriter ?? (async () => ({ createNode })));
  const access = async (): Promise<RemoteFieldWriterDeps> => {
    const adoBaseUrl = await deps.baseUrl();
    if (!adoBaseUrl) throw new Error(t("chat.noAdoUrl"));
    return { adoBaseUrl, projectId: deps.projectId, getToken: deps.getToken, fetchFn: deps.fetchFn };
  };
  return {
    // Reads the work item's revision (and for append/tags the live value) — or uses
    // the card's stored one — and writes with a test on /rev; a failed read, a tag with no
    // effect or a work item that changed since → no write.
    onApproveProposal: async (p) => {
      const a = await access();
      const w = await writer();
      return w.applyFieldProposal(p, w.remoteFieldAccess(a));
    },
    // The field card's current value and revision: on "Show current", when a
    // change card is shown and when Replace is applied in rich fields.
    onReadCurrent: async (id, field) => {
      const a = await access();
      return (await writer()).remoteFieldReader(a).readCurrent(id, field);
    },
    // Only after Apply in the custom field card; the value is checked again in the writer.
    onApplyCustomField: async (p) => {
      const a = await access();
      const w = await writer();
      return w.applyCustomField(p, w.remoteFieldAccess(a));
    },
    // Only after Apply in the link card; removal reads the relations first.
    onApplyLink: async (p) => {
      const a = await access();
      return (await writer()).applyLink(p, a);
    },
    // Only after Apply in the node card. beforeSend decides synchronously, right before
    // POST, whether the write may happen (Discard during loading → nothing is sent).

    onCreateNode: async (p, team, beforeSend) => {
      const a = await access();
      return (await nodeWriter()).createNode(p, { team, beforeSend }, a);
    },
  };
}
