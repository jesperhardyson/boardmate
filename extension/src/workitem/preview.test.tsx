import { test, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/preact";
import { Preview, type PreviewProps } from "./preview";
import { t } from "../i18n/en-panel-run";

const base: PreviewProps = {
  title: "Write description",
  fieldName: "Description",
  kind: "desc",
  text: "suggestion",
  status: "done",
  onApprove: () => {},
  onCancel: () => {},
  onRerun: () => {},
  onStop: () => {},
};
const apply = () => screen.getByRole("button", { name: t("run.apply") }) as HTMLButtonElement;

test("always shows one AI notice (the disclaimer, no separate badge), in every state", () => {
  for (const status of ["running", "done", "incomplete"] as const) {
    const { unmount } = render(<Preview {...base} status={status} />);
    expect(screen.queryByTestId("ai-badge")).toBeNull();
    expect(screen.getAllByText(t("ai.disclaimer"))).toHaveLength(1);
    unmount();
  }
});

test("Use in field, Run again and Cancel call the right callback", () => {
  const onApprove = vi.fn();
  const onCancel = vi.fn();
  const onRerun = vi.fn();
  render(<Preview {...base} onApprove={onApprove} onCancel={onCancel} onRerun={onRerun} />);
  fireEvent.click(screen.getByRole("button", { name: t("preview.cancel") }));
  expect(onCancel).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: /Run again/ }));
  expect(onRerun).toHaveBeenCalledOnce();
  expect(onApprove).not.toHaveBeenCalled();
  fireEvent.click(apply());
  expect(onApprove).toHaveBeenCalledOnce();
});

test("← All templates cancels like Cancel and gets focus when the view opens", () => {
  const onCancel = vi.fn();
  render(<Preview {...base} status="running" text="" onCancel={onCancel} />);
  const back = screen.getByRole("button", { name: "All templates" });
  expect(document.activeElement).toBe(back);
  fireEvent.click(back);
  expect(onCancel).toHaveBeenCalledOnce();
});

test("while running: Stop instead of Use; the skeleton only before the first text", () => {
  const onStop = vi.fn();
  const { rerender } = render(<Preview {...base} status="running" text="" onStop={onStop} />);
  screen.getByTestId("preview-loading");
  expect(screen.queryByRole("button", { name: t("run.apply") })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Stop/ }));
  expect(onStop).toHaveBeenCalledOnce();
  rerender(<Preview {...base} status="running" text="starting to arrive" onStop={onStop} />);
  expect(screen.queryByTestId("preview-loading")).toBeNull();
  screen.getByText("starting to arrive");
});

test("an incomplete response is marked and Run again is shown", () => {
  render(<Preview {...base} status="incomplete" text="half" />);
  expect(screen.getByText(t("preview.incomplete"))).toBeTruthy();
  screen.getByRole("button", { name: /Run again/ });
});

test("the loading indicator isn't shown for an incomplete (interrupted) empty response", () => {
  render(<Preview {...base} status="incomplete" text="" />);
  expect(screen.queryByTestId("preview-loading")).toBeNull();
});

test("Use is disabled for an empty, interrupted response — nothing to apply", () => {
  render(<Preview {...base} status="incomplete" text="  " />);
  expect(apply().disabled).toBe(true);
});

test("Use is enabled when there's text", () => {
  render(<Preview {...base} status="done" text="done" />);
  expect(apply().disabled).toBe(false);
});

test("the reminder to save shows only after Use in field, with Done and Undo instead of the actions", () => {
  const onDone = vi.fn();
  const onUndo = vi.fn();
  const { rerender } = render(<Preview {...base} />);
  screen.getByText("to the Description field");
  expect(screen.queryByText(/save the work item/)).toBeNull();
  rerender(<Preview {...base} applied onDone={onDone} onUndo={onUndo} />);
  screen.getByText("Description is updated in the form — save the work item to keep it.");
  expect(screen.queryByRole("button", { name: t("run.apply") })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(onUndo).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(onDone).toHaveBeenCalledOnce();
});

test("after Use in field without a way to undo: only Done", () => {
  render(<Preview {...base} applied onDone={() => {}} />);
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  screen.getByRole("button", { name: "Done" });
});

// --- The Suggestion/Original tabs (the user's decision 2026-10-19, instead of the diff) ---

const tab = (name: string) => screen.getByRole("tab", { name }) as HTMLButtonElement;

test("tabs: Suggestion is preselected and shows the suggestion formatted; Original shows the field's value formatted", () => {
  render(
    <Preview {...base} text="x" proposal="<p>New <strong>suggestion</strong></p>" current="<p>Old <em>value</em></p>" />,
  );
  screen.getByRole("tablist");
  expect(tab("Suggestion").getAttribute("aria-selected")).toBe("true");
  expect(tab("Original").getAttribute("aria-selected")).toBe("false");
  const panel = screen.getByRole("tabpanel");
  expect(panel.getAttribute("aria-labelledby")).toBe(tab("Suggestion").id);
  expect(panel.querySelector("strong")?.textContent).toBe("suggestion");
  expect(panel.textContent).not.toContain("Old");

  fireEvent.click(tab("Original"));
  expect(tab("Original").getAttribute("aria-selected")).toBe("true");
  const original = screen.getByRole("tabpanel");
  expect(original.querySelector("em")?.textContent).toBe("value");
  expect(original.textContent).not.toContain("New");
  // The word diff is gone from the view.
  expect(document.querySelector(".run-diff, ins, del")).toBeNull();
});

test("tabs: arrow keys switch tab and move focus (roving tabindex)", () => {
  render(<Preview {...base} proposal="<p>New</p>" current="<p>Old</p>" />);
  const proposal = tab("Suggestion");
  proposal.focus();
  expect(proposal.tabIndex).toBe(0);
  expect(tab("Original").tabIndex).toBe(-1);
  fireEvent.keyDown(proposal, { key: "ArrowRight" });
  expect(tab("Original").getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(tab("Original"));
  expect(tab("Original").tabIndex).toBe(0);
  fireEvent.keyDown(tab("Original"), { key: "ArrowRight" });
  expect(document.activeElement).toBe(tab("Suggestion"));
  fireEvent.keyDown(tab("Suggestion"), { key: "ArrowLeft" });
  expect(document.activeElement).toBe(tab("Original"));
  expect(screen.getByRole("tabpanel").textContent).toContain("Old");
});

test("tabs: an empty, unread or failed original gives only Suggestion (no tabs)", () => {
  for (const current of ["", "<p> </p>", "<p><br></p>", undefined, null]) {
    const { unmount } = render(<Preview {...base} proposal="<p>New</p>" current={current} />);
    expect(screen.queryByRole("tablist"), String(current)).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
    screen.getByText("New");
    unmount();
  }
});

test("tabs aren't shown while running; the next run starts on Suggestion", () => {
  const { rerender } = render(<Preview {...base} proposal="<p>New</p>" current="<p>Old</p>" />);
  fireEvent.click(tab("Original"));
  rerender(<Preview {...base} status="running" text="" proposal="" current="<p>Old</p>" />);
  expect(screen.queryByRole("tablist")).toBeNull();
  rerender(<Preview {...base} proposal="<p>New again</p>" current="<p>Old</p>" />);
  expect(tab("Suggestion").getAttribute("aria-selected")).toBe("true");
  screen.getByText("New again");
});

test("the preview builds elements from the allowlist: <img onerror> and <script> are never shown", () => {
  render(
    <Preview
      {...base}
      proposal={'<p>Text<img src=x onerror="alert(1)"></p><script>alert(2)</script>'}
      current={'<p>Old<img src=y onerror="alert(3)"><a href="javascript:x">link</a></p>'}
    />,
  );
  const view = document.querySelector(".run-view") as HTMLElement;
  expect(view.querySelector("img, script, a, [onerror]")).toBeNull();
  expect(view.textContent).not.toContain("alert(2)");
  screen.getByText("Text");
  fireEvent.click(tab("Original"));
  expect(view.querySelector("img, script, a, [onerror], [href]")).toBeNull();
  // The image shows as a chip (never as <img>).
  expect(screen.getByRole("tabpanel").textContent).toBe("OldImage 1link");
});

test("string field (formatted=false): suggestion and original show as plain text, tags as text", () => {
  render(<Preview {...base} formatted={false} text="Title <b>x</b>" proposal="Title <b>x</b>" current="Old title" />);
  const panel = screen.getByRole("tabpanel");
  expect(panel.querySelector("b")).toBeNull();
  expect(panel.textContent).toBe("Title <b>x</b>");
  fireEvent.click(tab("Original"));
  expect(screen.getByRole("tabpanel").textContent).toBe("Old title");
});

test("Use is disabled when the suggestion is empty after sanitizing (for example only an image)", () => {
  render(<Preview {...base} text="<img src=x>" proposal="" />);
  expect(apply().disabled).toBe(true);
});

test("focus doesn't fall to body when the buttons change: Stop → Run again, Run again → Stop", () => {
  const { rerender } = render(<Preview {...base} status="running" text="" />);
  const stop = screen.getByRole("button", { name: /Stop/ });
  stop.focus();
  rerender(<Preview {...base} status="incomplete" text="" />);
  // Use is disabled (empty text) → Run again is the next primary control.
  expect(document.activeElement).toBe(screen.getByRole("button", { name: /Run again/ }));
  rerender(<Preview {...base} status="running" text="" />);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: /Stop/ }));
  rerender(<Preview {...base} status="done" text="done" />);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: t("run.apply") }));
});

test("focus isn't moved if it stays on another control (for example ← All templates)", () => {
  const { rerender } = render(<Preview {...base} status="running" text="" />);
  const back = screen.getByRole("button", { name: "All templates" });
  expect(document.activeElement).toBe(back);
  rerender(<Preview {...base} status="done" text="done" />);
  expect(document.activeElement).toBe(back);
});

test("while streaming formatted HTML the text shows without tags, as text (never HTML)", () => {
  render(<Preview {...base} status="running" stripTags text={"<ul><li>a</li><li>b <img src=x onerror=alert(1)></li></ul>"} />);
  const stream = document.querySelector(".run-stream") as HTMLElement;
  expect(stream.textContent).toContain("a");
  expect(stream.textContent).not.toContain("<ul>");
  expect(stream.textContent).not.toContain("<li>");
  expect(stream.querySelector("ul, li, img")).toBeNull();
});

test("while streaming plain text the characters are left untouched", () => {
  render(<Preview {...base} status="running" text="a < b <c>" />);
  expect((document.querySelector(".run-stream") as HTMLElement).textContent).toBe("a < b <c>");
});
