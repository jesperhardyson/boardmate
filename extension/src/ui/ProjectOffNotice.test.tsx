import { test, expect } from "vitest";
import { render, screen } from "@testing-library/preact";
import { ProjectOffNotice } from "./ProjectOffNotice";

test("the notice: title, body and a link to the project settings", () => {
  render(<ProjectOffNotice href="https://dev.azure.com/o/p/_settings/x.settings-hub" />);
  expect(screen.getByText("Boardmate is off for this project")).toBeTruthy();
  expect(screen.getByText("A project administrator can turn it on in Project settings → Boardmate.")).toBeTruthy();
  const link = screen.getByRole("link", { name: /project settings/i }) as HTMLAnchorElement;
  expect(link.href).toBe("https://dev.azure.com/o/p/_settings/x.settings-hub");
  expect(link.rel).toContain("noopener");
});

test("without a known address the notice shows without a link", () => {
  render(<ProjectOffNotice />);
  expect(screen.getByText("Boardmate is off for this project")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});
