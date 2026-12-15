import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { ResultDialog, type ResultDialogProps } from "./ResultDialog";
import { t } from "../i18n/en-panel-run";
import { parseResultConfig } from "../workitem/result-dialog-config";

const base = (over: Partial<ResultDialogProps> = {}): ResultDialogProps => ({
  title: "Write acceptance criteria",
  fieldName: "Acceptance Criteria",
  current: "<p>Old criteria</p>",
  proposal: "<ul><li>Given a picked-up order</li></ul>",
  formatted: true,
  use: vi.fn(async () => null),
  undo: vi.fn(async () => null),
  close: vi.fn(),
  ...over,
});

test("Current and Suggested side by side, the work item in the subtitle, one AI notice and Run again / Cancel / Use in field", () => {
  render(<ResultDialog {...base({ workItemId: 54, workItemTitle: "Earn points" })} />);
  const current = screen.getByRole("region", { name: t("result.current") });
  const suggested = screen.getByRole("region", { name: t("result.suggested") });
  expect(current.textContent).toContain("Old criteria");
  expect(suggested.querySelector("li")?.textContent).toBe("Given a picked-up order");
  screen.getByText("#54 Earn points · to the Acceptance Criteria field");
  expect(screen.getAllByText(t("ai.disclaimer"))).toHaveLength(1);
  screen.getByRole("button", { name: /Run again/ });
  screen.getByRole("button", { name: t("preview.cancel") });
  screen.getByRole("button", { name: t("run.apply") });
  // The reminder to save shows only after Use in field.
  expect(screen.queryByText(/save the work item/)).toBeNull();
});

test("an empty field says so; a failed read says that instead", () => {
  const { unmount } = render(<ResultDialog {...base({ current: "" })} />);
  screen.getByText(t("result.empty"));
  unmount();
  render(<ResultDialog {...base({ current: null })} />);
  screen.getByText(t("result.unread"));
});

test("the suggestion never renders as HTML beyond the allowlist (no img or handlers)", () => {
  render(<ResultDialog {...base({ proposal: '<p>Hi<img src=x onerror="alert(1)"></p>' })} />);
  expect(document.querySelector("img, [onerror]")).toBeNull();
});

test("a string field shows plain text", () => {
  render(<ResultDialog {...base({ formatted: false, proposal: "<b>not bold</b>", current: "old" })} />);
  expect(screen.getByRole("region", { name: t("result.suggested") }).textContent).toContain("<b>not bold</b>");
});

test("Use in field writes via the panel, then the reminder to save shows with Undo and Done; Done closes with done", async () => {
  const p = base();
  render(<ResultDialog {...p} />);
  fireEvent.click(screen.getByRole("button", { name: t("run.apply") }));
  await screen.findByText("Acceptance Criteria is updated in the form — save the work item to keep it.");
  expect(p.use).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: t("run.apply") })).toBeNull();
  const done = screen.getByRole("button", { name: t("run.done") });
  await waitFor(() => expect(document.activeElement).toBe(done));
  fireEvent.click(done);
  expect(p.close).toHaveBeenCalledWith("done");
});

test("Undo writes the old value back and the suggestion can be used again", async () => {
  const p = base();
  render(<ResultDialog {...p} />);
  fireEvent.click(screen.getByRole("button", { name: t("run.apply") }));
  fireEvent.click(await screen.findByRole("button", { name: t("run.undo") }));
  await screen.findByRole("button", { name: t("run.apply") });
  expect(p.undo).toHaveBeenCalledOnce();
  expect(screen.queryByText(/save the work item/)).toBeNull();
});

test("a refused write shows the error and the dialog stays", async () => {
  const p = base({ use: vi.fn(async () => "The field is read-only") });
  render(<ResultDialog {...p} />);
  fireEvent.click(screen.getByRole("button", { name: t("run.apply") }));
  expect((await screen.findByRole("alert")).textContent).toBe("The field is read-only");
  screen.getByRole("button", { name: t("run.apply") });
  expect(p.close).not.toHaveBeenCalled();
});

test("a broken connection to the panel shows an error instead of hanging", async () => {
  const p = base({ use: vi.fn(async () => Promise.reject(new Error("gone"))) });
  render(<ResultDialog {...p} />);
  fireEvent.click(screen.getByRole("button", { name: t("run.apply") }));
  expect((await screen.findByRole("alert")).textContent).toBe(t("error.generic"));
});

test("Run again and Cancel close the dialog with their result; Escape cancels", () => {
  const p = base();
  render(<ResultDialog {...p} />);
  fireEvent.click(screen.getByRole("button", { name: /Run again/ }));
  expect(p.close).toHaveBeenLastCalledWith("rerun");
  fireEvent.click(screen.getByRole("button", { name: t("preview.cancel") }));
  expect(p.close).toHaveBeenLastCalledWith("cancel");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(p.close).toHaveBeenCalledTimes(3);
  expect(p.close).toHaveBeenLastCalledWith("cancel");
});

test("Use in field has focus when the dialog opens", async () => {
  render(<ResultDialog {...base()} />);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: t("run.apply") })));
});

test("parseResultConfig: the right shape passes (with the host's dialog), anything else gives null", () => {
  const use = async () => null;
  const dialog = { close: vi.fn() };
  const ok = parseResultConfig({ title: "T", fieldName: "F", current: null, proposal: "p", formatted: true, use, undo: use, workItemId: 5, dialog });
  expect(ok).toMatchObject({ title: "T", fieldName: "F", current: null, proposal: "p", formatted: true, workItemId: 5 });
  ok!.close!("done");
  expect(dialog.close).toHaveBeenCalledWith("done");
  expect(parseResultConfig(null)).toBeNull();
  expect(parseResultConfig({ title: "T", fieldName: "F", current: 3, proposal: "p", formatted: true, use, undo: use })).toBeNull();
  expect(parseResultConfig({ title: "T", fieldName: "F", current: "", proposal: "p", formatted: true, use: "x", undo: use })).toBeNull();
});

test("parseResultConfig: in a side panel the host passes panel.close", () => {
  const use = async () => null;
  const panel = { close: vi.fn() };
  parseResultConfig({ title: "T", fieldName: "F", current: null, proposal: "p", formatted: true, use, undo: use, panel })!.close!("done");
  expect(panel.close).toHaveBeenCalledWith("done");
});
