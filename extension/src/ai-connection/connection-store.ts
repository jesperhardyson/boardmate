import { extensionDataManager, isDocumentMissing } from "../host";
import { keyHash, SharedConflict, versionOf, type ConfirmedSetting, type ConnectionStore, type KeyConnection } from "./connection";

// Extension Data. The default scope is shared by everyone using the extension, who can both read and write it (measured
// live 2026-11-06). The User scope belongs to one user.

export interface DataPort {
  getDocument(collection: string, id: string, options?: { scopeType: string }): Promise<unknown>;
  setDocument(collection: string, doc: object, options?: { scopeType: string }): Promise<unknown>;
  deleteDocument(collection: string, id: string, options?: { scopeType: string }): Promise<unknown>;
}

const COLLECTION = "boardmate-ai";
const USER = { scopeType: "User" };

export function createConnectionStore(port: DataPort): ConnectionStore {
  const read = async (id: string, options?: { scopeType: string }): Promise<unknown> => {
    try {
      return await port.getDocument(COLLECTION, id, options);
    } catch (e) {
      if (isDocumentMissing(e)) return null;
      throw e;
    }
  };
  // __etag -1: the last save wins (the user's own documents: only that user writes them).
  const write = async (id: string, value: object, options?: { scopeType: string }): Promise<void> => {
    await port.setDocument(COLLECTION, { ...value, id, __etag: -1 }, options);
  };
  const clear = async (id: string, options?: { scopeType: string }): Promise<void> => {
    try {
      await port.deleteDocument(COLLECTION, id, options);
    } catch (e) {
      if (!isDocumentMissing(e)) throw e;
    }
  };

  return {
    readPersonal: () => read("personal", USER),
    writePersonal: (value) => write("personal", value, USER),
    clearPersonal: () => clear("personal", USER),
    readShared: () => read("shared"),
    writeShared: async (value, expected) => {
      try {
        const saved = await port.setDocument(COLLECTION, { ...value, id: "shared", ...(expected === undefined ? { __etag: -1 } : expected !== null ? { __etag: expected } : {}) });
        // The saved document normally carries its new version; if not, it's read back (the next save needs it).
        return versionOf(saved) ?? versionOf(await read("shared"));
      } catch (e) {
        // Changed, created or removed by someone else since the caller's read: a conflict, not an unknown error.
        const now = expected === undefined ? undefined : await read("shared").then(versionOf, () => undefined);
        if (now !== undefined && now !== expected) throw new SharedConflict();
        throw e;
      }
    },
    clearShared: () => clear("shared"),
    readConfirmed: async () => {
      const raw = await read("confirmed", USER);
      if (typeof raw !== "object" || raw === null) return null;
      // A confirmation from before addresses were confirmed has no baseUrl: it counts as none, so the user confirms once.
      const { provider, model, keyHash: hash, baseUrl } = raw as Record<string, unknown>;
      return typeof provider === "string" && typeof model === "string" && typeof hash === "string" && typeof baseUrl === "string"
        ? ({ provider, model, keyHash: hash, baseUrl } satisfies ConfirmedSetting)
        : null;
    },
    confirm: async (connection: KeyConnection) => {
      await write("confirmed", { provider: connection.provider, model: connection.model, keyHash: await keyHash(connection.apiKey), baseUrl: connection.baseUrl }, USER);
    },
  };
}

/** The store on this iframe's Extension Data manager, which renews its own token. */
export function hostConnectionStore(): ConnectionStore {
  return createConnectionStore({
    getDocument: async (c, id, o) => (await extensionDataManager()).getDocument(c, id, o),
    setDocument: async (c, doc, o) => (await extensionDataManager()).setDocument(c, doc, o),
    deleteDocument: async (c, id, o) => (await extensionDataManager()).deleteDocument(c, id, o),
  });
}
