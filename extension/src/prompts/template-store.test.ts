import { test, expect, vi } from "vitest";
import { createTemplateStore, type ExtensionDataManagerLike } from "./template-store";

function fakeMgr(): ExtensionDataManagerLike & {
  docs: Record<string, Record<string, unknown>[]>;
} {
  const docs: Record<string, Record<string, unknown>[]> = {
    "prompt-templates-org": [
      { id: "tmpl:o1", feature: "description", title: "Org A", description: "a", system: "A" },
    ],
    "prompt-templates-project": [
      { id: "tmpl:p1:x1", feature: "repro", title: "Proj X", description: "x", system: "X" },
      { id: "tmpl:p2:x2", feature: "repro", title: "Other project", description: "y", system: "Y" },
    ],
  };
  return {
    docs,
    getDocuments: vi.fn(async (collection: string) => docs[collection] ?? []),
    getDocument: vi.fn(async (collection: string, id: string) => {
      const doc = (docs[collection] ?? []).find((d) => d.id === id);
      if (!doc) throw new Error("not found");
      return doc;
    }),
    setDocument: vi.fn(async (collection: string, doc: Record<string, unknown>) => {
      docs[collection] = [...(docs[collection] ?? []).filter((d) => d.id !== doc.id), doc];
      return doc;
    }),
    deleteDocument: vi.fn(async (collection: string, id: string) => {
      docs[collection] = (docs[collection] ?? []).filter((d) => d.id !== id);
    }),
  };
}

test("listOrgTemplates strips the tmpl: prefix", async () => {
  const mgr = fakeMgr();
  const store = createTemplateStore(mgr);
  const result = await store.listOrgTemplates();
  expect(result).toEqual([
    { id: "o1", feature: "description", title: "Org A", description: "a", system: "A" },
  ]);
});

test("listProjectTemplates filters on the right project and strips the prefix", async () => {
  const mgr = fakeMgr();
  const store = createTemplateStore(mgr);
  const result = await store.listProjectTemplates("p1");
  expect(result).toEqual([
    { id: "x1", feature: "repro", title: "Proj X", description: "x", system: "X" },
  ]);
});

test("saveOrgTemplate writes with the tmpl: prefix", async () => {
  const mgr = fakeMgr();
  const store = createTemplateStore(mgr);
  await store.saveOrgTemplate({ id: "o2", feature: "summary", title: "New", description: "n", system: "N" });
  expect(mgr.setDocument).toHaveBeenCalledWith(
    "prompt-templates-org",
    expect.objectContaining({ id: "tmpl:o2" }),
  );
});

test("saveOrgTemplate keeps __etag when re-saving an existing template", async () => {
  // Without this, ADO's Extension Data service rejects re-saves with 400 Bad
  // Request (the same pattern host.ts's getDataStore().setValue already
  // solves for Project Context/the toggle).
  const docs: Record<string, Record<string, unknown>[]> = {
    "prompt-templates-org": [
      { id: "tmpl:o1", feature: "description", title: "Org A", description: "a", system: "A", __etag: 7 },
    ],
  };
  const mgr: ExtensionDataManagerLike = {
    getDocuments: vi.fn(async (c: string) => docs[c] ?? []),
    getDocument: vi.fn(async (c: string, id: string) => {
      const doc = (docs[c] ?? []).find((d) => d.id === id);
      if (!doc) throw new Error("not found");
      return doc;
    }),
    setDocument: vi.fn(async (c: string, doc: Record<string, unknown>) => {
      docs[c] = [...(docs[c] ?? []).filter((d) => d.id !== doc.id), doc];
      return doc;
    }),
    deleteDocument: vi.fn(),
  };
  const store = createTemplateStore(mgr);
  await store.saveOrgTemplate({
    id: "o1",
    feature: "description",
    title: "Org A, edited",
    description: "a",
    system: "A2",
  });
  expect(mgr.setDocument).toHaveBeenCalledWith(
    "prompt-templates-org",
    expect.objectContaining({ id: "tmpl:o1", __etag: 7 }),
  );
});

test("saveProjectTemplate writes with the tmpl:{projectId}: prefix", async () => {
  const mgr = fakeMgr();
  const store = createTemplateStore(mgr);
  await store.saveProjectTemplate("p1", {
    id: "x3",
    feature: "summary",
    title: "New",
    description: "n",
    system: "N",
  });
  expect(mgr.setDocument).toHaveBeenCalledWith(
    "prompt-templates-project",
    expect.objectContaining({ id: "tmpl:p1:x3" }),
  );
});

test("deleteProjectTemplate deletes with the right prefixed ID", async () => {
  const mgr = fakeMgr();
  const store = createTemplateStore(mgr);
  await store.deleteProjectTemplate("p1", "x1");
  expect(mgr.deleteDocument).toHaveBeenCalledWith("prompt-templates-project", "tmpl:p1:x1");
});

test("deleteOrgTemplate deletes with the right prefixed ID", async () => {
  const mgr = fakeMgr();
  const store = createTemplateStore(mgr);
  await store.deleteOrgTemplate("o1");
  expect(mgr.deleteDocument).toHaveBeenCalledWith("prompt-templates-org", "tmpl:o1");
});

test("listOrgTemplates gives an empty list when the collection doesn't exist yet (new install)", async () => {
  const mgr: ExtensionDataManagerLike = {
    getDocuments: vi.fn(async () => {
      throw new Error("DocumentCollectionDoesNotExist");
    }),
    getDocument: vi.fn(async () => {
      throw new Error("not found");
    }),
    setDocument: vi.fn(),
    deleteDocument: vi.fn(),
  };
  const store = createTemplateStore(mgr);
  await expect(store.listOrgTemplates()).resolves.toEqual([]);
});

test("listProjectTemplates gives an empty list when the collection doesn't exist yet (new install)", async () => {
  const mgr: ExtensionDataManagerLike = {
    getDocuments: vi.fn(async () => {
      throw new Error("DocumentCollectionDoesNotExist");
    }),
    getDocument: vi.fn(async () => {
      throw new Error("not found");
    }),
    setDocument: vi.fn(),
    deleteDocument: vi.fn(),
  };
  const store = createTemplateStore(mgr);
  await expect(store.listProjectTemplates("p1")).resolves.toEqual([]);
});

test("listOrgTemplates reads the v2 fields format, example and target when valid; invalid ones are removed", async () => {
  const mgr = fakeMgr();
  mgr.docs["prompt-templates-org"] = [
    { id: "tmpl:v2", feature: "description", title: "V2", description: "", system: "S", format: "list", example: "Ex", target: "Custom.Risk" },
    { id: "tmpl:bad", feature: "description", title: "Bad", description: "", system: "S", format: "html", example: 3, target: "not a field!" },
  ];
  const [v2, bad] = await createTemplateStore(mgr).listOrgTemplates();
  expect(v2).toMatchObject({ format: "list", example: "Ex", target: "Custom.Risk" });
  expect(bad).not.toHaveProperty("format");
  expect(bad).not.toHaveProperty("example");
  expect(bad).not.toHaveProperty("target");
});

test("saveProjectTemplate writes valid v2 fields and listProjectTemplates reads them back", async () => {
  const mgr = fakeMgr();
  const store = createTemplateStore(mgr);
  const t = {
    id: "v2", feature: "writing-mode", title: "Risk", description: "", system: "S {{title}}",
    format: "list" as const, example: "Bullet", target: "Custom.Risk",
  };
  await store.saveProjectTemplate("p1", t);
  expect(mgr.setDocument).toHaveBeenCalledWith(
    "prompt-templates-project",
    expect.objectContaining({ id: "tmpl:p1:v2", format: "list", example: "Bullet", target: "Custom.Risk" }),
  );
  const saved = (await store.listProjectTemplates("p1")).find((x) => x.id === "v2");
  expect(saved).toEqual(t);
});

test("saveOrgTemplate doesn't write invalid v2 fields: the template falls back to today's behavior for them", async () => {
  const mgr = fakeMgr();
  const store = createTemplateStore(mgr);
  await store.saveOrgTemplate({
    id: "bad", feature: "description", title: "B", description: "", system: "S",
    format: "html" as never, example: "x".repeat(5000), target: "not a field!",
  });
  const doc = mgr.docs["prompt-templates-org"]!.find((d) => d.id === "tmpl:bad")!;
  expect(doc).not.toHaveProperty("format");
  expect(doc).not.toHaveProperty("example");
  expect(doc).not.toHaveProperty("target");
  expect(doc).toMatchObject({ title: "B", system: "S", feature: "description" });
});

test("types and targets are saved and read back; invalid targets (not 2–4 valid refs) aren't saved", async () => {
  const mgr = fakeMgr();
  const store = createTemplateStore(mgr);
  const t = {
    id: "m", feature: "description", title: "M", description: "", system: "S",
    types: ["Bug", "Requirement"], targets: ["System.Description", "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d"],
  };
  await store.saveProjectTemplate("p1", t);
  expect((await store.listProjectTemplates("p1")).find((x) => x.id === "m")).toEqual(t);
  await store.saveOrgTemplate({ id: "bad", feature: "description", title: "B", description: "", system: "S", targets: ["System.Description"], types: [7 as never, ""] });
  const doc = mgr.docs["prompt-templates-org"]!.find((d) => d.id === "tmpl:bad")!;
  expect(doc).not.toHaveProperty("targets");
  expect(doc.types).toEqual([]);
});

test("wikiPages are saved and read back; invalid ones aren't saved (step C)", async () => {
  const mgr = fakeMgr();
  const store = createTemplateStore(mgr);
  const ref = `wiki:${btoa("w1|/DoD").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}`;
  const t = { id: "w", feature: "description", title: "W", description: "", system: "S {{wiki}}", wikiPages: [ref] };
  await store.saveProjectTemplate("p1", t);
  expect((await store.listProjectTemplates("p1")).find((x) => x.id === "w")).toEqual(t);
  await store.saveOrgTemplate({ id: "bad", feature: "description", title: "B", description: "", system: "S", wikiPages: ["repo:x"] });
  expect(mgr.docs["prompt-templates-org"]!.find((d) => d.id === "tmpl:bad")!).not.toHaveProperty("wikiPages");
});
