// @vitest-environment node
import { describe, expect, test, vi } from "vitest";
import { ADO_NOT_RESPONDING } from "@boardmate/shared/src/ai/engine/ado-fetch";
import { DEFAULT_DOC_CAPABILITIES, type SseChunk } from "@boardmate/shared";
import type { ConnectionStore } from "../ai-connection/connection";
import { adoUrlsFor } from "@boardmate/shared/src/ai/engine/auth/ado-urls";
import { STANDARD_EDITOR_FIELDS } from "../api/project-fields-client";
import { CONNECTION } from "../i18n/en-connection";
import type { StoredPromptTemplate } from "../prompts/template-store";
import { localEditorFields, localFieldRoles, localPreviewRun, localPromptPreview, type LocalPreviewDeps, type LocalSettingsDeps } from "./local-settings";

// Keeps the SDK out if org-header is ever pulled in (nothing imported here uses it today).
vi.mock("../org-header", () => ({ orgHeader: () => ({}) }));

const AI = "https://openrouter.ai/api/v1";
const PROJECT = "11111111-2222-3333-4444-555555555555";

const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const answer = (t: string) =>
  new Response(`${line({ choices: [{ delta: { content: t } }] })}${line({ choices: [{ delta: {}, finish_reason: "stop" }] })}data: [DONE]\n\n`, {
    headers: { "content-type": "text/event-stream" },
  });

/** Azure DevOps with work item 7 in the project and one Bug type; the AI service answers "Steps". */
function services(over: (u: string) => Response | undefined = () => undefined) {
  const urls: string[] = [];
  const fetchFn = (async (u: string) => {
    urls.push(u);
    const hit = over(u);
    if (hit) return hit;
    if (u.startsWith(AI)) return answer("Steps");
    if (u.includes("extmgmt.dev.azure.com")) return new Response(null, { status: 404 });
    if (u.includes("/wiql")) return Response.json({ workItems: [{ id: 7 }] });
    if (u.includes("/workitemsbatch")) return Response.json({ value: [{ id: 7, fields: { "System.Title": "Login fails" } }] });
    if (u.endsWith("/_apis/wit/fields?api-version=7.1") || /\/_apis\/wit\/fields\?/.test(u))
      return Response.json({ value: [{ referenceName: "System.Description", name: "Description", type: "html" }] });
    return Response.json({ value: [] });
  }) as unknown as typeof fetch;
  return { urls, fetchFn };
}

const session = { orgName: "my-org", orgId: "org-id", user: { id: "user-id" } };
const getAdoUrls = async () => adoUrlsFor("my-org");
const settingsDeps = (fetchFn: typeof fetch): LocalSettingsDeps => ({ session, getToken: async () => "ado-token", getAdoUrls, extensionId: "boardmate", readFieldRoles: async () => null, fetchFn });
const previewDeps = (fetchFn: typeof fetch): LocalPreviewDeps => ({
  session,
  getToken: async () => "ado-token",
  getAdoUrls,
  extension: { publisherId: "Hardyson", extensionId: "boardmate" },
  readProjectContext: async () => "",
  readCapabilities: async () => DEFAULT_DOC_CAPABILITIES,
  fetchFn,
});

const template: StoredPromptTemplate = { id: "t1", feature: "description", title: "T", description: "", system: "Write it." } as StoredPromptTemplate;

const store = (shared: unknown, personal: unknown = null): ConnectionStore => ({
  readPersonal: async () => personal,
  writePersonal: async () => {},
  clearPersonal: async () => {},
  readShared: async () => shared,
  writeShared: async () => {},
  clearShared: async () => {},
  readConfirmed: async () => null,
  confirm: async () => {},
});

const collect = async (it: AsyncIterable<SseChunk>) => {
  const out: SseChunk[] = [];
  for await (const c of it) out.push(c);
  return out;
};

describe("local settings reads", () => {
  test("the editor's fields come from the project, with no server call", async () => {
    const s = services();
    const fields = await localEditorFields(PROJECT, settingsDeps(s.fetchFn));
    expect(fields.length).toBeGreaterThan(0);
    expect(s.urls.every((u) => u.startsWith("https://dev.azure.com/my-org/"))).toBe(true);
  });

  test("the editor's fields fall back to the standard fields on an error", async () => {
    const s = services(() => new Response(null, { status: 500 }));
    expect(await localEditorFields(PROJECT, settingsDeps(s.fetchFn))).toBe(STANDARD_EDITOR_FIELDS);
  });

  test("the field roles table is null when the project's types can't be read", async () => {
    const s = services(() => new Response(null, { status: 500 }));
    expect(await localFieldRoles(PROJECT, settingsDeps(s.fetchFn))).toBeNull();
  });

  test("unknown ADO addresses make no call", async () => {
    const s = services();
    const deps = { ...settingsDeps(s.fetchFn), getAdoUrls: async () => null };
    expect(await localFieldRoles(PROJECT, deps)).toBeNull();
    expect(await localEditorFields(PROJECT, deps)).toBe(STANDARD_EDITOR_FIELDS);
    await expect(localPromptPreview(PROJECT, 7, template, { ...previewDeps(s.fetchFn), getAdoUrls: async () => null })).rejects.toThrow(ADO_NOT_RESPONDING);
    expect(s.urls).toEqual([]);
  });
});

describe("the template editor's test run", () => {
  test("the preview shows the template and the work item, with no AI call", async () => {
    const s = services();
    const preview = await localPromptPreview(PROJECT, 7, template, previewDeps(s.fetchFn));
    expect(preview.system).toContain("Write it.");
    expect(preview.user).toContain("Login fails");
    expect(s.urls.some((u) => u.startsWith(AI))).toBe(false);
  });

  test("the preview names a work item outside the project", async () => {
    const s = services((u) => (u.includes("/wiql") ? Response.json({ workItems: [] }) : undefined));
    await expect(localPromptPreview(PROJECT, 7, template, previewDeps(s.fetchFn))).rejects.toThrow("the work item is not in the project");
  });

  test("an invalid template is refused before any call", async () => {
    const s = services();
    await expect(localPromptPreview(PROJECT, 7, { ...template, system: "" }, previewDeps(s.fetchFn))).rejects.toThrow("invalid template");
    expect(s.urls).toEqual([]);
  });

  test("the run sends nothing until this user has a connection", async () => {
    const s = services();
    const chunks = await collect(localPreviewRun(PROJECT, 7, template, new AbortController().signal, { ...previewDeps(s.fetchFn), store: store(null) }));
    expect(chunks).toEqual([{ type: "error", message: CONNECTION.previewNeedsConnection }]);
    expect(s.urls).toEqual([]);
  });

  test("an unconfirmed shared key sends nothing either", async () => {
    const s = services();
    const shared = { provider: "openrouter", model: "m1", apiKey: "k" };
    const chunks = await collect(localPreviewRun(PROJECT, 7, template, new AbortController().signal, { ...previewDeps(s.fetchFn), store: store(shared) }));
    expect(chunks).toEqual([{ type: "error", message: CONNECTION.previewNeedsConnection }]);
    expect(s.urls.some((u) => u.startsWith(AI))).toBe(false);
  });

  test("with a personal key the run streams the model's answer", async () => {
    const s = services();
    const personal = { provider: "openrouter", model: "m1", apiKey: "k" };
    const chunks = await collect(localPreviewRun(PROJECT, 7, template, new AbortController().signal, { ...previewDeps(s.fetchFn), store: store(null, personal) }));
    expect(chunks).toEqual([{ type: "delta", text: "Steps" }, { type: "done" }]);
  });
});
