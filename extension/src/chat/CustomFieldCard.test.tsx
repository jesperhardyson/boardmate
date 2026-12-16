import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { CustomFieldCard } from "./CustomFieldCard";
import { fill, t } from "../i18n/en-custom";
import { checkCustomFieldValue } from "@boardmate/shared/src/custom-fields";

const numberCheck = checkCustomFieldValue("number", "lots");
// The message comes from shared.
const numberError = numberCheck.ok ? "" : numberCheck.error;

const PICK = {
  workItemId: 4,
  field: "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d",
  fieldName: "Requirement level",
  kind: "pick",
  newValue: "Should",
  mode: "replace",
  allowed: ["Must", "Should", "Could"],
};

test("the card shows the field's name (never the reference name) and pick offers only the allowed values", () => {
  render(<CustomFieldCard proposal={PICK} onApply={vi.fn()} onDone={vi.fn()} />);
  expect(screen.getByText(fill(t("custom.title"), { field: "Requirement level", id: 4 }))).toBeTruthy();
  expect(screen.queryByText(/3f2a9c1e/)).toBeNull();
  // ≤ 6 values: buttons (radio group) with only the allowed values.
  const group = screen.getByRole("radiogroup", { name: t("custom.valueLabel") });
  expect([...group.querySelectorAll('[role="radio"]')].map((b) => b.textContent)).toEqual(["Must", "Should", "Could"]);
  expect(screen.getByRole("radio", { name: "Should" }).getAttribute("aria-checked")).toBe("true");
});

test("Apply writes the (edited) value and shows Saved; nothing is written before the click", async () => {
  const onApply = vi.fn(async () => null);
  const onDone = vi.fn();
  render(<CustomFieldCard proposal={{ ...PICK, kind: "number", newValue: "3", allowed: undefined }} onApply={onApply} onDone={onDone} />);
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.input(screen.getByLabelText(t("custom.valueLabel")), { target: { value: "2.5" } });
  fireEvent.click(screen.getByRole("button", { name: t("custom.approve") }));
  await screen.findByText(t("custom.saved"));
  expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ newValue: "2.5", kind: "number" }));
  expect(onDone).toHaveBeenCalledWith("Changed the field Requirement level on #4 to 2.5.");
});

test("custom HTML field: the markdown shows formatted under the text box and follows the editing; multiline text isn't shown that way", () => {
  const html = { ...PICK, kind: "html", newValue: "- one\n- **two**", allowed: undefined };
  const { container, unmount } = render(<CustomFieldCard proposal={html} onApply={vi.fn()} onDone={vi.fn()} />);
  expect([...container.querySelectorAll(".proposal-rich li")].map((li) => li.textContent)).toEqual(["one", "two"]);
  fireEvent.input(screen.getByLabelText(t("custom.valueLabel")), { target: { value: "1. three" } });
  expect(container.querySelector(".proposal-rich ol li")?.textContent).toBe("three");
  unmount();
  const { container: c2 } = render(<CustomFieldCard proposal={{ ...html, kind: "multiline" }} onApply={vi.fn()} onDone={vi.fn()} />);
  expect(c2.querySelector(".proposal-rich")).toBeNull();
});

test("an invalid edited value disables Apply and explains", () => {
  render(<CustomFieldCard proposal={{ ...PICK, kind: "number", newValue: "3", allowed: undefined }} onApply={vi.fn()} onDone={vi.fn()} />);
  fireEvent.input(screen.getByLabelText(t("custom.valueLabel")), { target: { value: "lots" } });
  expect((screen.getByRole("button", { name: t("custom.approve") }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toBe(numberError);
});

test("date and yes/no have their own controls; an invalid suggestion from the stream isn't shown", () => {
  const { unmount } = render(
    <CustomFieldCard proposal={{ ...PICK, kind: "date", newValue: "2026-11-01", allowed: undefined }} onApply={vi.fn()} onDone={vi.fn()} />,
  );
  expect((screen.getByLabelText(t("custom.valueLabel")) as HTMLInputElement).type).toBe("date");
  unmount();
  const b = render(<CustomFieldCard proposal={{ ...PICK, kind: "bool", newValue: "yes", allowed: undefined }} onApply={vi.fn()} onDone={vi.fn()} />);
  expect(screen.getByRole("radio", { name: t("custom.yes") }).getAttribute("aria-checked")).toBe("true");
  screen.getByRole("radio", { name: t("custom.no") });
  b.unmount();
  const { container } = render(<CustomFieldCard proposal={{ ...PICK, newValue: "Maybe" }} onApply={vi.fn()} onDone={vi.fn()} />);
  expect(container.textContent).toBe("");
});

test("a write error is shown and Apply can be retried; Discard writes nothing", async () => {
  const onApply = vi.fn(async () => {
    throw new Error("The work item has changed");
  });
  render(<CustomFieldCard proposal={PICK} onApply={onApply} onDone={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: t("custom.approve") }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("The work item has changed"));
  expect((screen.getByRole("button", { name: t("custom.approve") }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: t("custom.reject") }));
  expect(screen.getByText(t("chat.proposalRejected"))).toBeTruthy();
  expect(onApply).toHaveBeenCalledTimes(1);
});

test("an uncertain addition is locked and gives the 'may have gone through' trace turn", async () => {
  const onApply = vi.fn(async () => {
    throw Object.assign(new Error("The change may have been saved"), { uncertain: true });
  });
  const onDone = vi.fn();
  render(<CustomFieldCard proposal={{ ...PICK, kind: "html", newValue: "more", mode: "append", allowed: undefined }} onApply={onApply} onDone={onDone} />);
  fireEvent.click(screen.getByRole("button", { name: t("custom.approve") }));
  await waitFor(() => expect(onDone).toHaveBeenCalledWith(
    "The change to Requirement level on #4 may have gone through — check in Azure DevOps before you try again.",
  ));
  expect(screen.queryByRole("button", { name: t("custom.approve") })).toBeNull();
});

test("person fields can't be edited in the card (only via find_person)", () => {
  render(<CustomFieldCard proposal={{ ...PICK, kind: "person", newValue: "DOMAIN\\anna", allowed: undefined }} onApply={vi.fn()} onDone={vi.fn()} />);
  expect((screen.getByLabelText(t("custom.valueLabel")) as HTMLInputElement).readOnly).toBe(true);
});

test("onBusy reports when the write is in progress and when it's done", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const onBusy = vi.fn();
  render(<CustomFieldCard proposal={PICK} onApply={() => gate} onDone={vi.fn()} onBusy={onBusy} />);
  fireEvent.click(screen.getByRole("button", { name: t("custom.approve") }));
  expect(onBusy).toHaveBeenLastCalledWith(true);
  release();
  await waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(false));
});

test("pick with more than 6 values: combobox without a free value; the choice is written on Apply", async () => {
  const onApply = vi.fn(async () => null);
  const allowed = ["A1", "A2", "A3", "A4", "A5", "A6", "A7"];
  render(<CustomFieldCard proposal={{ ...PICK, newValue: "A2", allowed }} onApply={onApply} onDone={vi.fn()} />);
  expect(screen.queryByRole("radiogroup")).toBeNull();
  const box = screen.getByRole("combobox", { name: t("custom.valueLabel") });
  fireEvent.input(box, { target: { value: "made-up" } });
  fireEvent.blur(box);
  expect((box as HTMLInputElement).value).toBe("A2");
  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.mouseDown(screen.getByRole("option", { name: "A7" }));
  fireEvent.click(screen.getByRole("button", { name: t("custom.approve") }));
  await waitFor(() => expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ newValue: "A7" })));
});

test("pick with buttons: another choice is written on Apply", async () => {
  const onApply = vi.fn(async () => null);
  render(<CustomFieldCard proposal={PICK} onApply={onApply} onDone={vi.fn()} />);
  fireEvent.click(screen.getByRole("radio", { name: "Could" }));
  fireEvent.click(screen.getByRole("button", { name: t("custom.approve") }));
  await waitFor(() => expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ newValue: "Could" })));
});

/** The card's "current → new" row. */
const changeRow = () => document.querySelector(".proposal-change");
const findChange = () => waitFor(() => changeRow() ?? Promise.reject(new Error("no row")));

test("a short field shows its current value → the new one (one read; an empty field shows —)", async () => {
  const SP = { workItemId: 51, field: "Microsoft.VSTS.Scheduling.StoryPoints", fieldName: "Story Points", kind: "number", newValue: "3", mode: "replace" };
  const onReadCurrent = vi.fn(async () => ({ value: "", rev: 7 }));
  render(<CustomFieldCard proposal={SP} onApply={vi.fn()} onDone={vi.fn()} onReadCurrent={onReadCurrent} />);
  expect((await findChange()).textContent).toBe("— → 3");
  expect(onReadCurrent).toHaveBeenCalledOnce();
  expect(onReadCurrent).toHaveBeenCalledWith(51, "Microsoft.VSTS.Scheduling.StoryPoints");
  // The edited value follows.
  fireEvent.input(screen.getByLabelText(t("custom.valueLabel")), { target: { value: "5" } });
  expect(changeRow()?.textContent).toBe("— → 5");
});

test("the current value: a filled field shows it; a failed read shows no row; rich fields are never read", async () => {
  const SP = { workItemId: 51, field: "Microsoft.VSTS.Scheduling.StoryPoints", fieldName: "Story Points", kind: "number", newValue: "3", mode: "replace" };
  const { unmount } = render(<CustomFieldCard proposal={SP} onApply={vi.fn()} onDone={vi.fn()} onReadCurrent={async () => "8"} />);
  expect((await findChange()).textContent).toBe("8 → 3");
  unmount();
  const failing = vi.fn(async () => Promise.reject(new Error("403")));
  const second = render(<CustomFieldCard proposal={SP} onApply={vi.fn()} onDone={vi.fn()} onReadCurrent={failing} />);
  await waitFor(() => expect(failing).toHaveBeenCalled());
  expect(changeRow()).toBeNull();
  second.unmount();
  const read = vi.fn(async () => "");
  render(<CustomFieldCard proposal={{ ...SP, kind: "html", newValue: "x" }} onApply={vi.fn()} onDone={vi.fn()} onReadCurrent={read} />);
  expect(read).not.toHaveBeenCalled();
});

test("Apply passes the revision from the card's read, so the write tests what the user saw", async () => {
  const onApply = vi.fn(async () => null);
  const onReadCurrent = vi.fn(async () => ({ value: "2", rev: 9 }));
  render(<CustomFieldCard proposal={{ ...PICK, kind: "number", newValue: "3", allowed: undefined }} onApply={onApply} onDone={vi.fn()} onReadCurrent={onReadCurrent} />);
  await screen.findByText("2");
  fireEvent.click(screen.getByRole("button", { name: t("custom.approve") }));
  await screen.findByText(t("custom.saved"));
  expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ newValue: "3", rev: 9 }));
});

test("without a read revision, Apply sends no revision, and never one that came with the suggestion", async () => {
  const onApply = vi.fn(async () => null);
  render(<CustomFieldCard proposal={{ ...PICK, kind: "number", newValue: "3", allowed: undefined, rev: 4 }} onApply={onApply} onDone={vi.fn()} onReadCurrent={async () => "2"} />);
  await screen.findByText("2");
  fireEvent.click(screen.getByRole("button", { name: t("custom.approve") }));
  await screen.findByText(t("custom.saved"));
  expect((onApply.mock.calls as unknown as [object][])[0]![0]).not.toHaveProperty("rev");
});
