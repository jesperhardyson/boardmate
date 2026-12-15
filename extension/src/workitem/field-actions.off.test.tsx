import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { FieldActions, type FieldActionTemplate } from "./field-actions";
import type { SseChunk } from "@boardmate/shared";
import { OFF_TITLE } from "../i18n/en-project-off";
import { PROJECT_NOT_ENABLED, PROJECT_OFF_CODE } from "../api/project-off";

const SETTINGS = "https://dev.azure.com/o/Proj/_settings/x.settings-hub";
const tmpl: FieldActionTemplate = {
  id: "d",
  refName: "System.Description",
  title: "Write description",
  feature: "description",
  description: "",
  provenance: "standard",
  variables: { fixed: [], fields: [], unknown: [] },
};
const insights = { detail: "Analyze", count: null, onOpen: vi.fn() };
const play = () => screen.getByLabelText("Run Write description") as HTMLButtonElement;

test("off: the notice with the settings link; Run and the Insights row are greyed out, not hidden, and run nothing", () => {
  const run = vi.fn();
  render(<FieldActions templates={[tmpl]} run={run} writer={{ setFieldValue: vi.fn() }} manageUrl={SETTINGS} insights={insights} projectOff />);
  screen.getByText(OFF_TITLE);
  expect((screen.getByRole("link", { name: "Open project settings" }) as HTMLAnchorElement).href).toBe(SETTINGS);
  expect(play().disabled).toBe(true);
  expect(play().getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(play());
  expect(run).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  const row = document.querySelector(".more-menu-insights") as HTMLButtonElement;
  expect(row.disabled).toBe(true);
  expect(row.getAttribute("aria-disabled")).toBe("true");
});

test("off: a run requested from Insights doesn't start", () => {
  const run = vi.fn();
  render(<FieldActions templates={[tmpl]} run={run} writer={{ setFieldValue: vi.fn() }} projectOff startRequest={{ templateId: "d", key: 1 }} />);
  expect(run).not.toHaveBeenCalled();
});

test("on: no notice and Run starts the template", async () => {
  const run = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "done" };
  });
  render(<FieldActions templates={[tmpl]} run={run} writer={{ setFieldValue: vi.fn() }} manageUrl={SETTINGS} />);
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
  expect(play().disabled).toBe(false);
  fireEvent.click(play());
  await waitFor(() => expect(run).toHaveBeenCalled());
});

test("a call answers not enabled: back to the list with the notice, not an error in the focus view", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "error", code: PROJECT_OFF_CODE, message: PROJECT_NOT_ENABLED };
  }
  render(<FieldActions templates={[tmpl]} run={run} writer={{ setFieldValue: vi.fn() }} manageUrl={SETTINGS} />);
  fireEvent.click(play());
  await screen.findByText(OFF_TITLE);
  expect(screen.queryByText(PROJECT_NOT_ENABLED)).toBeNull();
  expect(play().disabled).toBe(true);
});
