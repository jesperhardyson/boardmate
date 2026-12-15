import { test, expect } from "vitest";
import { projectContextUrl, projectSettingsUrl, workItemUrl } from "./host";

test("projectContextUrl points to the hub's Project context (?view=context)", () => {
  expect(projectContextUrl("https://dev.azure.com/Contoso", "p-1", "pub.ext")).toBe(
    "https://dev.azure.com/Contoso/p-1/_apps/hub/pub.ext.boards-hub?view=context",
  );
});

test("projectSettingsUrl builds ADO's standard URL for an extension admin hub", () => {
  const url = projectSettingsUrl("https://dev.azure.com/Contoso", "MyProject", "pub.ext");
  expect(url).toBe("https://dev.azure.com/Contoso/MyProject/_settings/pub.ext.settings-hub");
});

test("workItemUrl builds ADO's standard URL for a work item", () => {
  const url = workItemUrl("https://dev.azure.com/Contoso", "MyProject", 123);
  expect(url).toBe("https://dev.azure.com/Contoso/MyProject/_workitems/edit/123");
});

// --- Links to iterations and areas ---

import { pathUrl } from "./host";

const ORG = "https://dev.azure.com/Contoso";
const it = (path: string) => ({ kind: "iteration" as const, path });
const area = (path: string) => ({ kind: "area" as const, path });

test("pathUrl: iteration with team → the default team's taskboard, each segment URL-encoded", () => {
  expect(pathUrl(ORG, "Tailspin", it("Tailspin\\Iteration 1"), "Tailspin Team")).toBe(
    "https://dev.azure.com/Contoso/Tailspin/_sprints/taskboard/Tailspin%20Team/Tailspin/Iteration%201",
  );
  expect(pathUrl(ORG, "My project", it("My project\\R&D\\Sprint ?5"), "Team #1/É")).toBe(
    "https://dev.azure.com/Contoso/My%20project/_sprints/taskboard/Team%20%231%2F%C3%89/My%20project/R%26D/Sprint%20%3F5",
  );
});

const wiqlOf = (url: string | undefined) => new URL(url!).searchParams.get("wiql");

test("pathUrl: area → temporary query with AreaPath UNDER, encoded WIQL", () => {
  const url = pathUrl(ORG, "My project", area("My project\\Web"), "T")!;
  expect(url.startsWith("https://dev.azure.com/Contoso/My%20project/_queries/query/?wiql=")).toBe(true);
  expect(url).not.toContain(" ");
  expect(wiqlOf(url)).toBe(
    "SELECT [System.Id],[System.Title],[System.State] FROM WorkItems WHERE [System.TeamProject] = @project " +
      "AND [System.AreaPath] UNDER 'My project\\Web' ORDER BY [System.ChangedDate] DESC",
  );
});

test("pathUrl: iteration without team → the query with IterationPath; ' is doubled in WIQL", () => {
  const url = pathUrl(ORG, "P", it("P\\Ola's sprint"), undefined);
  expect(url).toContain("/P/_queries/query/?wiql=");
  expect(wiqlOf(url)).toContain("[System.IterationPath] UNDER 'P\\Ola''s sprint' ORDER BY");
});

test("pathUrl: unknown project name → no link", () => {
  expect(pathUrl(ORG, "", it("P\\S1"), "T")).toBeUndefined();
  expect(pathUrl(ORG, "", area("P\\W"), undefined)).toBeUndefined();
});

// --- Final review K1: the ADO address via the SDK's location service ---

import { resolveAdoBaseUrl } from "./host";

const loc = (url: string) => async () => url;

test("Services: the location service gives the org URL (trailing slash removed)", async () => {
  expect(await resolveAdoBaseUrl({ getLocation: loc("https://dev.azure.com/Contoso/"), isHosted: true, hostName: "Contoso" })).toBe(
    "https://dev.azure.com/Contoso",
  );
});

test("Server: the collection URL from the location service, not dev.azure.com", async () => {
  expect(
    await resolveAdoBaseUrl({
      getLocation: loc("https://ado.contoso.local/tfs/DefaultCollection/"),
      isHosted: false,
      hostName: "DefaultCollection",
    }),
  ).toBe("https://ado.contoso.local/tfs/DefaultCollection");
});

test("Server: failed resolution → no address (never dev.azure.com)", async () => {
  const failing = async () => {
    throw new Error("no service");
  };
  for (const getLocation of [failing, loc(""), loc("not a url"), loc("ftp://ado/x")]) {
    expect(await resolveAdoBaseUrl({ getLocation, isHosted: false, hostName: "DefaultCollection" })).toBeUndefined();
  }
});

test("Services: failed resolution or non-https → the org URL on dev.azure.com", async () => {
  const failing = async () => {
    throw new Error("x");
  };
  for (const getLocation of [failing, loc("http://dev.azure.com/Contoso/")]) {
    expect(await resolveAdoBaseUrl({ getLocation, isHosted: true, hostName: "Contoso" })).toBe("https://dev.azure.com/Contoso");
  }
});

test("Services: a location outside the Microsoft hosts falls back to dev.azure.com/{org}", async () => {
  for (const url of ["https://evil.example/Contoso/", "https://dev.azure.com.evil.example/Contoso", "https://ado.contoso.local/tfs/C"]) {
    expect(await resolveAdoBaseUrl({ getLocation: loc(url), isHosted: true, hostName: "Contoso" }), url).toBe("https://dev.azure.com/Contoso");
  }
});

test("Services: a legacy {org}.visualstudio.com location is kept", async () => {
  expect(await resolveAdoBaseUrl({ getLocation: loc("https://contoso.visualstudio.com/"), isHosted: true, hostName: "contoso" })).toBe(
    "https://contoso.visualstudio.com",
  );
});

test("the address has no query, fragment or credentials", async () => {
  expect(
    await resolveAdoBaseUrl({ getLocation: loc("https://u:p@ado.contoso.local/tfs/Coll/?x=1#y"), isHosted: false, hostName: "Coll" }),
  ).toBe("https://ado.contoso.local/tfs/Coll");
});

test("manageTemplatesUrl: the project name is URL-encoded and the extension ID (dev/prod) is used", async () => {
  const { manageTemplatesUrl } = await import("./host");
  expect(manageTemplatesUrl("https://tfs/DefaultCollection", "My Project/é", "Hardyson.boardmate")).toBe(
    "https://tfs/DefaultCollection/My%20Project%2F%C3%A9/_settings/Hardyson.boardmate.settings-hub",
  );
  expect(manageTemplatesUrl("https://tfs/c", "P", "Hardyson.boardmate-preview")).toContain(
    "Hardyson.boardmate-preview.settings-hub",
  );
});

test("manageTemplatesUrl: incomplete information gives undefined (the option is hidden)", async () => {
  const { manageTemplatesUrl } = await import("./host");
  expect(manageTemplatesUrl(undefined, "P", "a.b")).toBeUndefined();
  expect(manageTemplatesUrl("https://tfs/c", "", "a.b")).toBeUndefined();
  expect(manageTemplatesUrl("https://tfs/c", "P", "")).toBeUndefined();
});

// --- Field writing: the form's response false = refused ---

import { fieldWriter } from "./host";
import type { IWorkItemFormService } from "azure-devops-extension-api/WorkItemTracking";

const formWith = (result: boolean) => ({ setFieldValue: async () => result }) as unknown as IWorkItemFormService;

test("fieldWriter: the form accepts the value → no error", async () => {
  await expect(fieldWriter(formWith(true)).setFieldValue("System.Description", "x")).resolves.toBeUndefined();
});

test("fieldWriter: the form refuses (read-only/invalid) → error with the field's name", async () => {
  await expect(fieldWriter(formWith(false)).setFieldValue("System.Description", "x")).rejects.toThrow(/Couldn't update the Description field/);
});

// --- The page's AdoUrls: Services from the org name, Server from the collection URL ---

import { resolveAdoUrls } from "./host";
import { adoUrlsFor } from "@boardmate/shared/src/ai/engine/auth/ado-urls";

const base = (url: string | undefined) => async () => url;
const allFive = (url: string) => ({ ado: url, search: url, identity: url, extmgmt: url, analytics: url });

test("resolveAdoUrls: hosted → the Services hosts for the org name", async () => {
  expect(await resolveAdoUrls({ isHosted: true, hostName: "contoso", getBaseUrl: base("https://dev.azure.com/contoso") })).toEqual(adoUrlsFor("contoso"));
});

test("resolveAdoUrls: not hosted → every field is the collection URL, path kept", async () => {
  const url = "https://ado.local/tfs/DefaultCollection";
  expect(await resolveAdoUrls({ isHosted: false, hostName: "DefaultCollection", getBaseUrl: base(url) })).toEqual(allFive(url));
});

test("resolveAdoUrls: not hosted without a base URL → null (never dev.azure.com)", async () => {
  expect(await resolveAdoUrls({ isHosted: false, hostName: "DefaultCollection", getBaseUrl: base(undefined) })).toBeNull();
});

test("resolveAdoUrls: not hosted over http keeps http", async () => {
  const url = "http://ado.local/DefaultCollection";
  expect(await resolveAdoUrls({ isHosted: false, hostName: "DefaultCollection", getBaseUrl: base(url) })).toEqual(allFive(url));
});

test("resolveAdoUrls: on Server the collection name is not checked as an org name", async () => {
  const url = "https://ado.local/tfs/Default_Collection";
  expect(await resolveAdoUrls({ isHosted: false, hostName: "Default_Collection.x", getBaseUrl: base(url) })).toEqual(allFive(url));
  expect(await resolveAdoUrls({ isHosted: false, hostName: "DefaultCollection", getBaseUrl: base("https://ado.local/DefaultCollection") })).toEqual(
    allFive("https://ado.local/DefaultCollection"),
  );
});

test("resolveAdoUrls: a Services host or a failing lookup on a non-hosted page → null", async () => {
  expect(await resolveAdoUrls({ isHosted: false, hostName: "contoso", getBaseUrl: base("https://dev.azure.com/contoso") })).toBeNull();
  const failing = async () => {
    throw new Error("no service");
  };
  expect(await resolveAdoUrls({ isHosted: false, hostName: "DefaultCollection", getBaseUrl: failing })).toBeNull();
});

test("resolveAdoUrls: hosted with a name that is not an org name → null", async () => {
  expect(await resolveAdoUrls({ isHosted: true, hostName: "not an org", getBaseUrl: base(undefined) })).toBeNull();
});

test("Server: a Services host or another invalid collection URL from the location service → no address", async () => {
  for (const url of ["https://dev.azure.com/Contoso/", "https://contoso.visualstudio.com/", "https://ado.local./tfs/C", "https://almsearch.dev.azure.com/c"]) {
    expect(await resolveAdoBaseUrl({ getLocation: loc(url), isHosted: false, hostName: "C" }), url).toBeUndefined();
  }
  expect(await resolveAdoBaseUrl({ getLocation: loc("http://ado.local:8080/tfs/C/"), isHosted: false, hostName: "C" })).toBe(
    "http://ado.local:8080/tfs/C",
  );
});
