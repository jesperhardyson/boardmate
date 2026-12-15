import { expect, test, vi } from "vitest";

vi.mock("azure-devops-extension-sdk", () => ({
  getHost: () => ({ id: "org-id", name: "my-org", isHosted: true }),
  getUser: () => ({ id: "user-id", displayName: "A User", name: "a@example.com" }),
}));

const { currentOrg, currentUser } = await import("./host-session");

test("the organization comes from the SDK's host", () => {
  expect(currentOrg()).toEqual({ id: "org-id", name: "my-org" });
});

test("the user comes from the SDK", () => {
  expect(currentUser()).toEqual({ id: "user-id", displayName: "A User", uniqueName: "a@example.com" });
});
