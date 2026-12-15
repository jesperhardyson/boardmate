import { test, expect } from "vitest";
import { categoryOf, loadPanelStatic, loadTypeInfo, reviewTemplatesFor, templatesForFields, withRunnableStandards, type PanelStaticDeps } from "./panel-data";

const tpl = (id: string, feature: string) => ({ id, feature, title: id, description: "" });

function deferredDeps() {
  const started: string[] = [];
  const release: Array<() => void> = [];
  const later = <T>(name: string, value: T) => () => {
    started.push(name);
    return new Promise<T>((r) => release.push(() => r(value)));
  };
  const deps: PanelStaticDeps = {
    listOrgTemplates: later("org", [tpl("o1", "description")]),
    listProjectTemplates: later("project", [tpl("p1", "acceptance")]),
    loadHiddenOrgTemplateIds: later("hidden", ["o-hidden"]),
    loadProjectContext: later("context", ""),
  };
  return { deps, started, releaseAll: () => release.forEach((r) => r()) };
}

test("loadPanelStatic starts all independent fetches in the same round", async () => {
  const { deps, started, releaseAll } = deferredDeps();
  const loading = loadPanelStatic(deps);
  await Promise.resolve();
  expect(started.sort()).toEqual(["context", "hidden", "org", "project"]);
  releaseAll();
  const result = await loading;
  expect(result.templates.map((t) => t.id)).toContain("p1");
});

test("loadPanelStatic hides org templates the project opted out of", async () => {
  const { deps, releaseAll } = deferredDeps();
  deps.listOrgTemplates = async () => [tpl("o1", "description"), tpl("o-hidden", "description")];
  const loading = loadPanelStatic(deps);
  releaseAll();
  await Promise.resolve();
  const ids = (await loading).templates.map((t) => t.id);
  expect(ids).toContain("o1");
  expect(ids).not.toContain("o-hidden");
});

test("templatesForFields only shows templates whose field exists on the work item's type", () => {
  const all = [
    { ...tpl("a", "description"), provenance: "org" as const },
    { ...tpl("b", "acceptance"), provenance: "project" as const },
  ];
  const onlyDescription = templatesForFields(all, [
    { referenceName: "System.Description", type: 4 },
    { referenceName: "System.Title", type: 0 },
  ]);
  expect(onlyDescription.map((t) => t.id)).toEqual(["a"]);
  expect(onlyDescription[0].refName).toBe("System.Description");
});

// --- the project context is read once per iframe, together with the static data ---

test.each([
  ["text", " Answer briefly ", true],
  ["empty", "", false],
  ["whitespace", "  \n ", false],
])("loadPanelStatic: hasProjectContext for %s context", async (_n, text, expected) => {
  const { deps, releaseAll } = deferredDeps();
  deps.loadProjectContext = async () => text;
  const loading = loadPanelStatic(deps);
  releaseAll();
  expect((await loading).hasProjectContext).toBe(expected);
});

test("loadPanelStatic: a failed context read doesn't take down the panel (no badge)", async () => {
  const { deps, releaseAll } = deferredDeps();
  deps.loadProjectContext = async () => Promise.reject(new Error("down"));
  const loading = loadPanelStatic(deps);
  releaseAll();
  const result = await loading;
  expect(result.hasProjectContext).toBe(false);
});

// --- target via field ---

const field = (referenceName: string, type?: number, name?: string) => ({ referenceName, type, name });
const HTML = 4;
const STRING = 0;

test("templatesForFields: a template with target Custom.Risk shows on a type with the field, not on a type without it", () => {
  const all = [
    { ...tpl("risk", "description"), target: "Custom.Risk", provenance: "project" as const },
  ];
  const withRisk = templatesForFields(all, [field("System.Title", STRING), field("Custom.Risk", HTML, "Risk")]);
  expect(withRisk.map((t) => t.id)).toEqual(["risk"]);
  expect(withRisk[0].refName).toBe("Custom.Risk");
  expect(withRisk[0].fieldLabel).toBe("Risk");
  expect(withRisk[0].targetKind).toBe("html");
  // The type has Description but not the target field: feature no longer decides.
  expect(templatesForFields(all, [field("System.Description", HTML)])).toEqual([]);
});

test("templatesForFields: the target field's kind comes from the form's field type (String → line, PlainText → text, unknown type → none)", () => {
  const all = [
    { ...tpl("t", "description"), target: "System.Title", provenance: "org" as const },
    { ...tpl("p", "description"), target: "Custom.Note", provenance: "org" as const },
    { ...tpl("s", "description"), target: "Custom.Code", provenance: "org" as const },
  ];
  const result = templatesForFields(all, [field("System.Title", STRING), field("Custom.Note", 3), field("Custom.Code")]);
  expect(result.map((t) => [t.id, t.targetKind])).toEqual([
    ["t", "line"],
    ["p", "text"],
    ["s", undefined],
  ]);
});

test.each([
  ["Integer", 1],
  ["DateTime", 2],
  ["TreePath", 5],
  ["History", 6],
  ["Double", 7],
  ["Boolean", 9],
  ["Identity", 10],
  ["PicklistString", 11],
])("templatesForFields: targets of type %s aren't shown (the model's text doesn't belong there)", (_name, type) => {
  const all = [{ ...tpl("x", "description"), target: "Custom.Target", provenance: "org" as const }];
  expect(templatesForFields(all, [field("Custom.Target", type)])).toEqual([]);
});

test("templatesForFields: the template's used variables are parsed from instruction and example; format comes along", () => {
  const all = [
    {
      ...tpl("v", "description"),
      system: "Write based on {{title}} and {{field:Custom.Risk}}",
      example: "As {{assigned_to}}",
      format: "list" as const,
      provenance: "org" as const,
    },
  ];
  const [t] = templatesForFields(all, [field("System.Description", HTML)]);
  expect(t.variables).toEqual({ fixed: ["title", "assigned_to"], fields: ["Custom.Risk"], unknown: [] });
  expect(t.format).toBe("list");
});

test("templatesForFields: an old template without target writes to the field for its feature", () => {
  const all = [{ ...tpl("old", "acceptance"), provenance: "org" as const }];
  const [t] = templatesForFields(all, [field("Microsoft.VSTS.Common.AcceptanceCriteria", HTML)]);
  expect(t.refName).toBe("Microsoft.VSTS.Common.AcceptanceCriteria");
  expect(t.variables).toEqual({ fixed: [], fields: [], unknown: [] });
});

test("templatesForFields: workflow fields, picklists and identity fields are never write targets", () => {
  const mk = (id: string, target: string) => ({ ...tpl(id, "writing-mode"), target, provenance: "project" as const });
  const shown = templatesForFields(
    [mk("state", "System.State"), mk("reason", "System.Reason"), mk("pick", "Custom.Level"), mk("who", "Custom.Owner"), mk("ok", "Custom.Risk")],
    [
      { referenceName: "System.State", type: 0 },
      { referenceName: "System.Reason", type: 0 },
      { referenceName: "Custom.Level", type: 0, isPicklist: true },
      { referenceName: "Custom.Owner", type: 0, isIdentity: true },
      { referenceName: "Custom.Risk", type: 0 },
    ],
  );
  expect(shown.map((t) => t.id)).toEqual(["ok"]);
});

// --- Field mapping: the standard templates' targets via the roles ---

const stdAc = { ...tpl("default-acceptance", "acceptance"), target: "Microsoft.VSTS.Common.AcceptanceCriteria", provenance: "standard" as const };
const GUID = "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d";

test("the Acceptance criteria standard template writes to the type's custom acceptance field (name match, GUID ref)", () => {
  const shown = templatesForFields(
    [stdAc],
    [
      { referenceName: "System.Description", name: "Description", type: 4 },
      { referenceName: GUID, name: "Acceptance requirements", type: 4 },
    ],
    { type: "Requirement", mapping: null },
  );
  expect(shown.map((t) => [t.id, t.refName, t.fieldLabel])).toEqual([["default-acceptance", GUID, "Acceptance requirements"]]);
});

test("a Basic Issue without an acceptance field doesn't show the template; the admin's None hides it too", () => {
  expect(templatesForFields([stdAc], [{ referenceName: "System.Description", name: "Description", type: 4 }], { type: "Issue", mapping: null })).toEqual([]);
  const withStd = [{ referenceName: "Microsoft.VSTS.Common.AcceptanceCriteria", name: "Acceptance Criteria", type: 4 }];
  expect(templatesForFields([stdAc], withStd, { type: "Story", mapping: { Story: { acceptance: null } } })).toEqual([]);
  // Without role context (old path): as before.
  expect(templatesForFields([stdAc], withStd).map((t) => t.refName)).toEqual(["Microsoft.VSTS.Common.AcceptanceCriteria"]);
});

test("custom templates with target aren't affected by the roles", () => {
  const own = { ...tpl("p1", "writing-mode"), target: "Custom.Risk", provenance: "project" as const };
  const shown = templatesForFields([own], [{ referenceName: "Custom.Risk", name: "Risk", type: 4 }], { type: "Requirement", mapping: { Requirement: { acceptance: "Custom.Risk" } } });
  expect(shown.map((t) => t.refName)).toEqual(["Custom.Risk"]);
});

test("loadPanelStatic reads the role mapping (error → null, the panel doesn't break)", async () => {
  const base = {
    listOrgTemplates: async () => [],
    listProjectTemplates: async () => [],
    loadHiddenOrgTemplateIds: async () => [],
    loadProjectContext: async () => "",
  };
  expect((await loadPanelStatic({ ...base, loadFieldRoles: async () => ({ Requirement: { size: null } }) })).fieldRoles).toEqual({ Requirement: { size: null } });
  expect((await loadPanelStatic({ ...base, loadFieldRoles: async () => Promise.reject(new Error("down")) })).fieldRoles).toBeNull();
  expect((await loadPanelStatic(base)).fieldRoles).toBeNull();
});

const ACC = "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d";

test("templatesForFields: templates with types only show on those types (case-insensitive); without a type as today", () => {
  const all = [{ ...tpl("bug", "description"), target: "System.Description", types: ["Bug"], provenance: "project" as const }];
  const fields = [field("System.Description", HTML)];
  expect(templatesForFields(all, fields, { type: "bug", mapping: null }).map((t) => t.id)).toEqual(["bug"]);
  expect(templatesForFields(all, fields, { type: "User Story", mapping: null })).toEqual([]);
  expect(templatesForFields(all, fields).map((t) => t.id)).toEqual(["bug"]);
});

test("templatesForFields: a multi-target template only shows when the type has all target fields, as writable fields", () => {
  const multi = [{ ...tpl("m", "description"), targets: ["System.Description", ACC], provenance: "project" as const }];
  const both = templatesForFields(multi, [field("System.Description", HTML, "Description"), field(ACC, HTML, "Acceptance")]);
  expect(both).toHaveLength(1);
  expect(both[0].refName).toBe("System.Description");
  expect(both[0].targetFields).toEqual([
    { refName: "System.Description", fieldLabel: "Description", targetKind: "html" },
    { refName: ACC, fieldLabel: "Acceptance", targetKind: "html" },
  ]);
  expect(templatesForFields(multi, [field("System.Description", HTML)])).toEqual([]);
  const picklist = [field("System.Description", HTML), { ...field(ACC, 0, "Acceptance"), isPicklist: true }];
  expect(templatesForFields(multi, picklist)).toEqual([]);
});

test("review templates (checklist) aren't write templates; reviewTemplatesFor filters them by type", () => {
  const all = [
    { ...tpl("g", "review"), format: "checklist" as const, provenance: "standard" as const },
    { ...tpl("g-bug", "review"), format: "checklist" as const, types: ["Bug"], provenance: "project" as const },
  ];
  expect(templatesForFields(all, [field("System.Description", HTML)])).toEqual([]);
  expect(reviewTemplatesFor(all, "User Story").map((t) => t.id)).toEqual(["g"]);
  expect(reviewTemplatesFor(all, "Bug").map((t) => t.id)).toEqual(["g", "g-bug"]);
});

// --- Standard templates per type ---

const REQ = "Microsoft.RequirementCategory";
const BUG = "Microsoft.BugCategory";
const std = (id: string, over: Record<string, unknown> = {}) => ({
  ...tpl(id, "description"),
  target: "System.Description" as string | undefined,
  variables: { fixed: ["title" as const], fields: [], unknown: [] },
  provenance: "standard" as const,
  ...over,
});
const descFields = [field("System.Description", HTML, "Description")];

test("standard templates with categories only show for the work item's category; templates without a category always", () => {
  const all = [std("all"), std("req", { categories: [REQ] }), std("bug", { categories: [BUG] })];
  const ids = (category: string | null | undefined) =>
    templatesForFields(all, descFields, { type: "Requirement", mapping: null, category }).map((t) => t.id);
  expect(ids(REQ)).toEqual(["all", "req"]);
  expect(ids(BUG)).toEqual(["all", "bug"]);
  // Unknown category (read error, type without category) or unknown type: only the templates for all types.
  expect(ids(null)).toEqual(["all"]);
  expect(ids(undefined)).toEqual(["all"]);
  expect(templatesForFields(all, descFields).map((t) => t.id)).toEqual(["all"]);
});

test("the category doesn't affect custom templates (they have types)", () => {
  const own = { ...tpl("p", "description"), target: "System.Description", categories: [BUG], provenance: "project" as const };
  expect(templatesForFields([own], descFields, { type: "Requirement", mapping: null, category: REQ }).map((t) => t.id)).toEqual(["p"]);
});

test("the standard template's variables come from the metadata (no instruction in the panel)", () => {
  const [t] = templatesForFields([std("v", { variables: { fixed: ["title", "parent"], fields: [], unknown: [] } })], descFields);
  expect(t.variables).toEqual({ fixed: ["title", "parent"], fields: [], unknown: [] });
});

test("the fallback target is used when the type lacks the main target; otherwise the main target", () => {
  const bug = std("res", { target: "Microsoft.VSTS.TCM.ReproSteps", fallbackTarget: "System.Description" });
  const roles = { type: "Bug", mapping: null, category: null };
  const withRepro = [field("Microsoft.VSTS.TCM.ReproSteps", HTML, "Repro Steps"), ...descFields];
  expect(templatesForFields([bug], withRepro, roles).map((t) => t.refName)).toEqual(["Microsoft.VSTS.TCM.ReproSteps"]);
  expect(templatesForFields([bug], descFields, roles).map((t) => t.refName)).toEqual(["System.Description"]);
  expect(templatesForFields([bug], [field("System.Title", STRING)], roles)).toEqual([]);
  // The admin's "None" for repro steps: the fallback target applies.
  const none = { ...roles, mapping: { Bug: { repro: null } } };
  expect(templatesForFields([bug], withRepro, none).map((t) => t.refName)).toEqual(["System.Description"]);
});

test("a standard template without a target shows as text only: no field, textOnly and format text", () => {
  const [t] = templatesForFields([std("txt", { target: undefined, feature: "summary", format: "text" })], [field("System.Title", STRING)]);
  expect(t).toMatchObject({ id: "txt", refName: "", textOnly: true, targetKind: "text", format: "text" });
  // A custom template without a target and without a field for its feature still isn't shown.
  expect(templatesForFields([{ ...tpl("own", "summary"), provenance: "project" as const }], [field("System.Title", STRING)])).toEqual([]);
});

test("the title template writes System.Title as one line", () => {
  const titleTemplate = std("default-title", { target: "System.Title", feature: "writing-mode", format: "text" });
  const [t] = templatesForFields([titleTemplate], [field("System.Title", STRING, "Title")], { type: "Bug", mapping: null, category: BUG });
  expect([t.refName, t.targetKind]).toEqual(["System.Title", "line"]);
});

test("loadPanelStatic hides standard templates the project opted out of; the panel carries no instruction", async () => {
  const loaded = await loadPanelStatic({
    listOrgTemplates: async () => [],
    listProjectTemplates: async () => [],
    loadHiddenOrgTemplateIds: async () => ["default-user-story"],
    loadProjectContext: async () => "",
  });
  const ids = loaded.templates.filter((t) => t.provenance === "standard").map((t) => t.id);
  expect(ids).toContain("default-criteria-scenarios");
  expect(ids).not.toContain("default-user-story");
  expect(loaded.templates.some((t) => t.provenance === "standard" && "system" in t)).toBe(false);
});

test("loadTypeInfo: categories and catalog flag; error and timeout give null", async () => {
  expect(await loadTypeInfo(async () => ({ typeCategories: { Requirement: REQ }, standardTemplates: true }), 1000)).toEqual({
    typeCategories: { Requirement: REQ },
    standardTemplates: true,
  });
  // Neither categories nor flag in the answer.
  expect(await loadTypeInfo(async () => ({}), 1000)).toEqual({ typeCategories: null, standardTemplates: false });
  expect(await loadTypeInfo(async () => Promise.reject(new Error("down")), 1000)).toBeNull();
  expect(await loadTypeInfo(() => new Promise(() => {}), 5)).toBeNull();
});

test("withRunnableStandards: without the catalog flag only the original standard templates", () => {
  const all = [
    std("default-description"),
    std("default-summary"),
    std("default-user-story"),
    std("default-title"),
    { ...tpl("own", "description"), provenance: "project" as const },
  ];
  const ids = (info: Parameters<typeof withRunnableStandards>[1]) => withRunnableStandards(all, info).map((t) => t.id);
  expect(ids({ typeCategories: null, standardTemplates: true })).toEqual(all.map((t) => t.id));
  expect(ids({ typeCategories: { Requirement: REQ }, standardTemplates: false })).toEqual(["default-description", "default-summary", "own"]);
  expect(ids(null)).toEqual(["default-description", "default-summary", "own"]);
});

test("categoryOf looks up the type's category case-insensitively; an unknown type or map gives null", () => {
  expect(categoryOf({ "User Story": REQ }, "user story")).toBe(REQ);
  expect(categoryOf({ "User Story": REQ }, "Bug")).toBeNull();
  expect(categoryOf(null, "Bug")).toBeNull();
  expect(categoryOf({ Bug: BUG }, undefined)).toBeNull();
});
