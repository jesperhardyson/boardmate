import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { FieldProposalList, groupable, type FieldEntry } from "./FieldGroupCard";
import type { ChatProposal, FieldProposalStatus } from "./FieldProposalCard";
import { fill, t } from "../i18n/en-cards";

const renderRef = (id: number, key: string) => <span key={key}>{`ref-${id}`}</span>;
const assign = (id: number, name = "Anna Svensson"): ChatProposal => ({
  workItemId: id,
  field: "System.AssignedTo",
  newValue: "anna.svensson@contoso.com",
  displayName: name,
});
const state = (id: number): ChatProposal => ({ workItemId: id, field: "System.State", newValue: "Active", allowed: ["New", "Active"] });
const description = (id: number): ChatProposal => ({ workItemId: id, field: "System.Description", newValue: "Long text", mode: "append" });

/** A host like ChatPanel: owns the statuses; Apply resolves when the write is done. */
function Host(props: {
  proposals: ChatProposal[];
  write?: (p: ChatProposal, rev: number | undefined) => Promise<void>;
  onReadCurrent?: (id: number, field: string) => Promise<{ value: string; rev?: number }>;
  traces?: string[];
}) {
  const [entries, setEntries] = useState<FieldEntry[]>(() =>
    props.proposals.map((proposal, key) => ({ key, proposal, status: "idle" as FieldProposalStatus, error: null })),
  );
  const set = (key: number, status: FieldProposalStatus, error: string | null = null) =>
    setEntries((prev) => prev.map((e) => (e.key === key ? { ...e, status, error } : e)));
  return (
    <FieldProposalList
      entries={entries}
      renderRef={renderRef}
      onReadCurrent={props.onReadCurrent}
      onApprove={async (key, rev, p, traceFor) => {
        set(key, "applying");
        try {
          await (props.write ?? (async () => {}))(p, rev);
          set(key, "applied");
          props.traces?.push(traceFor());
        } catch (e) {
          set(key, "idle", (e as Error).message);
        }
      }}
      onReject={(key) => set(key, "rejected")}
      onInvalid={() => {}}
    />
  );
}

const rowBoxes = () => (screen.getAllByRole("checkbox") as HTMLInputElement[]).filter((b) => b.closest("tbody"));

test("groupable: short and scalar fields only — rich text fields (Description, Acceptance criteria) keep their own card", () => {
  expect(groupable(assign(1))).toBe(true);
  expect(groupable(state(1))).toBe(true);
  expect(groupable({ workItemId: 1, field: "Microsoft.VSTS.Common.Priority", newValue: "1" })).toBe(true);
  expect(groupable({ workItemId: 1, field: "System.IterationPath", newValue: "P\\S1" })).toBe(true);
  expect(groupable({ workItemId: 1, field: "System.Tags", newValue: "x", mode: "add" })).toBe(true);
  expect(groupable({ workItemId: 1, field: "System.Title", newValue: "New title" })).toBe(true);
  expect(groupable(description(1))).toBe(false);
  expect(groupable({ workItemId: 1, field: "Microsoft.VSTS.Common.AcceptanceCriteria", newValue: "x" })).toBe(false);
});

test("one field change keeps today's single card", () => {
  const { container } = render(<Host proposals={[assign(51)]} />);
  expect(container.querySelector(".change-table")).toBeNull();
  expect(container.querySelectorAll(".proposal")).toHaveLength(1);
});

test("two field changes become ONE table card: header with counts, one row per change, old → new, no pills for one field", async () => {
  const reads = vi.fn(async (id: number) => ({ value: id === 51 ? "Anna Smith" : "", rev: id }));
  const { container } = render(<Host proposals={[assign(51), assign(57)]} onReadCurrent={reads} />);
  expect(container.querySelectorAll(".proposal")).toHaveLength(1);
  expect(container.querySelector(".proposal-title")?.textContent).toContain(fill(t("chat.fieldGroupTitle"), { n: 2, m: 2 }));
  const rows = [...container.querySelectorAll("tbody tr")];
  expect(rows).toHaveLength(2);
  expect(rows[0].textContent).toContain("ref-51");
  expect(rows[0].querySelector(".proposal-new")?.textContent).toBe("Anna Svensson");
  await waitFor(() => expect(rows[0].querySelector("del")?.textContent).toBe("Anna Smith"));
  expect(rowBoxes().every((b) => b.checked)).toBe(true);
  expect(container.querySelector(".change-pills")).toBeNull();
  expect(screen.getByRole("button", { name: fill(t("chat.applyN"), { n: 2 }) })).toBeTruthy();
});

test("an empty current value shows as the single card does: Unassigned for a person, – for other fields (no extra reads)", async () => {
  const reads = vi.fn(async (id: number) => ({ value: "", rev: id }));
  const { container } = render(<Host proposals={[assign(51), state(57)]} onReadCurrent={reads} />);
  const rows = [...container.querySelectorAll("tbody tr")];
  await waitFor(() => expect(rows[0].querySelector("del")?.textContent).toBe(t("chat.assignNone")));
  await waitFor(() => expect(rows[1].querySelector("del")?.textContent).toBe("–"));
  expect(reads).toHaveBeenCalledTimes(2);
});

test("an unassigned suggestion shows Unassigned as the new value; the old value only after a successful read", async () => {
  const reads = vi.fn(async () => {
    throw new Error("no access");
  });
  const { container } = render(<Host proposals={[assign(51), { ...assign(57), newValue: "", displayName: "" }]} onReadCurrent={reads} />);
  const rows = [...container.querySelectorAll("tbody tr")];
  expect(rows[1].querySelector(".proposal-new")?.textContent).toBe(t("chat.assignNone"));
  await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
  expect(container.querySelector("tbody del")).toBeNull();
});

test("filter pills only with 2+ distinct fields; rich text changes stay in their own card next to the table", () => {
  const { container } = render(<Host proposals={[assign(51), state(57), description(51)]} />);
  expect(container.querySelectorAll(".change-table")).toHaveLength(1);
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(container.querySelector(".change-pills")).not.toBeNull();
  // The table card and the description's own card.
  expect(container.querySelectorAll(".proposal")).toHaveLength(2);
});

test("Apply n writes only the selected rows, one at a time with each row's read revision, with ✓/failure per row and a summary in place", async () => {
  const order: string[] = [];
  const write = vi.fn(async (p: ChatProposal, rev: number | undefined) => {
    order.push(`${p.workItemId}@${rev}`);
    if (p.workItemId === 57) throw new Error("locked");
  });
  const traces: string[] = [];
  const reads = vi.fn(async (id: number) => ({ value: "", rev: id * 10 }));
  const { container } = render(<Host proposals={[assign(51), assign(57), assign(58)]} write={write} onReadCurrent={reads} traces={traces} />);
  await waitFor(() => expect(reads).toHaveBeenCalledTimes(3));
  fireEvent.click(rowBoxes()[2]);
  fireEvent.click(screen.getByRole("button", { name: fill(t("chat.applyN"), { n: 2 }) }));
  await waitFor(() => expect(container.textContent).toContain(fill(t("chat.changeSum"), { done: 1, failed: 1 })));
  expect(order).toEqual(["51@510", "57@570"]);
  const rows = [...container.querySelectorAll("tbody tr")];
  expect(rows[0].textContent).toContain("✓");
  expect(rows[1].textContent).toContain(fill(t("chat.changeFailed"), { error: "locked" }));
  expect(traces).toHaveLength(1);
});

test("Discard discards every row: the card collapses to Discarded and nothing is written", () => {
  const write = vi.fn(async () => {});
  render(<Host proposals={[assign(51), assign(57)]} write={write} />);
  fireEvent.click(screen.getByRole("button", { name: t("chat.reject") }));
  expect(screen.getByText(t("chat.proposalRejected"))).toBeTruthy();
  expect(write).not.toHaveBeenCalled();
});
