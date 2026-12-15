// @vitest-environment node
import { describe, expect, test } from "vitest";
import { adoUrlsFor } from "@boardmate/shared/src/ai/engine/auth/ado-urls";
import { localToolContext, type LocalSession } from "./local-tools";

interface Call {
  url: string;
  auth?: string;
  redirect?: string;
}

/** Answers the project people's WIQL and batch with one person, and the identity search with Kim. */
function ado() {
  const calls: Call[] = [];
  const fetchFn = (async (u: string, init: RequestInit = {}) => {
    calls.push({ url: u, auth: ((init.headers ?? {}) as Record<string, string>).Authorization, redirect: init.redirect as string });
    if (u.includes("/_apis/identities")) {
      return Response.json({ value: [{ id: "k1", providerDisplayName: "Kim Berg", properties: { Account: { $value: "kim@example.com" } } }] });
    }
    if (u.includes("/wiql")) return Response.json({ workItems: [{ id: 1 }] });
    if (u.includes("/workitemsbatch")) {
      return Response.json({ value: [{ fields: { "System.AssignedTo": { displayName: "Ann Lind", uniqueName: "ann@example.com", id: "a1" } } }] });
    }
    return Response.json({});
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

const session = (over: Partial<LocalSession> = {}): LocalSession => ({
  token: "ado-token",
  orgName: "my-org",
  orgId: "org-id",
  user: { id: "user-id", displayName: "A User" },
  adoUrls: adoUrlsFor("my-org"),
  ...over,
});

describe("localToolContext", () => {
  test("the context's hosts are the session's ADO addresses", () => {
    const ctx = localToolContext(session(), "p1", {});
    expect(ctx.adoBaseUrl).toBe("https://dev.azure.com/my-org");
    expect(ctx.searchBaseUrl).toBe(adoUrlsFor("my-org").search);
    expect(ctx).toMatchObject({ token: "ado-token", projectId: "p1", userId: "user-id", org: { id: "org-id", name: "my-org" } });
  });

  test("a Server collection's addresses are used as given, never the org name's Services hosts", () => {
    const base = "https://ado.contoso.local/tfs/DefaultCollection";
    const adoUrls = { ado: base, search: base, identity: base, extmgmt: base, analytics: base };
    const ctx = localToolContext(session({ orgName: "DefaultCollection", adoUrls }), "p1", {});
    expect(ctx).toMatchObject({ adoBaseUrl: base, searchBaseUrl: base, analyticsBaseUrl: base });
  });

  test("searchIdentities calls only the organization's identity host with the ADO token", async () => {
    const a = ado();
    const found = await localToolContext(session(), "p1", { fetchFn: a.fetchFn }).searchIdentities!("Kim");
    expect(found).toEqual([expect.objectContaining({ uniqueName: "kim@example.com" })]);
    expect(a.calls).toHaveLength(1);
    expect(a.calls[0]!.url.startsWith("https://vssps.dev.azure.com/my-org/_apis/identities")).toBe(true);
    expect(a.calls[0]!.auth).toBe("Bearer ado-token");
    expect(a.calls[0]!.redirect).toBe("error");
  });

  test("the people list is cached per organization and user", async () => {
    const a = ado();
    const wiql = () => a.calls.filter((c) => c.url.includes("/wiql")).length;
    const own = session({ orgId: "cache-org" });
    await localToolContext(own, "p1", { fetchFn: a.fetchFn }).listPeople!();
    await localToolContext(own, "p1", { fetchFn: a.fetchFn }).listPeople!();
    expect(wiql()).toBe(1);
    await localToolContext(session({ orgId: "other-org" }), "p1", { fetchFn: a.fetchFn }).listPeople!();
    await localToolContext(session({ orgId: "cache-org", user: { id: "other-user" } }), "p1", { fetchFn: a.fetchFn }).listPeople!();
    expect(wiql()).toBe(3);
  });

  test("currentUser is set only when both names are known", () => {
    expect(localToolContext(session(), "p1", {}).currentUser).toBeUndefined();
    const both = localToolContext(session({ user: { id: "user-id", displayName: "A User", uniqueName: "a@example.com" } }), "p1", {});
    expect(both.currentUser).toMatchObject({ displayName: "A User", uniqueName: "a@example.com" });
  });
});
