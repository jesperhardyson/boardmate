import { test, expect, vi } from "vitest";
import { render } from "@testing-library/preact";
import type { SourceRef } from "@boardmate/shared";

const getHost = vi.fn();
vi.mock("azure-devops-extension-sdk", () => ({ getHost: () => getHost() }));

import { BuiltOn } from "./focus-view";

test("Based on: on a legacy {org}.visualstudio.com org, pages at the engine's dev.azure.com base are linked, other orgs aren't", () => {
  getHost.mockReturnValue({ name: "contoso", isHosted: true });
  const ours: SourceRef = { key: "s1", kind: "wiki", title: "Ours", url: "https://dev.azure.com/contoso/p/_wiki/wikis/W/1/Ours" };
  const theirs: SourceRef = { key: "s2", kind: "wiki", title: "Theirs", url: "https://dev.azure.com/fabrikam/p/_wiki/wikis/W/1/Theirs" };
  const { container } = render(<BuiltOn sources={[ours, theirs]} unread={0} orgUrl="https://contoso.visualstudio.com" />);
  expect(Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"))).toEqual([ours.url]);
  expect(container.textContent).toContain("Theirs");
});
