import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import type { LinkProposal, MoveProposal } from "@boardmate/shared";
import { LinkProposalCard, MoveProposalCard } from "./BatchProposalCards";
import { FieldProposalCard } from "./FieldProposalCard";
import { fill, t } from "../i18n/en-cards";

const MOVE: MoveProposal = {
  field: "System.IterationPath",
  value: "P\\Sprint 6",
  items: [
    { id: 10, title: "Root", type: "User Story", current: "P\\Sprint 5" },
    { id: 11, title: "Child A", type: "Task", current: "P\\Sprint 5" },
    { id: 12, title: "Child B <b>x</b>", type: "Task", current: "P" },
  ],
};

const renderRef = (id: number, key: string) => <span key={key}>{`ref-${id}`}</span>;
const renderPath = (kind: string, path: string) => <a href={`#${kind}`}>{`path:${path}`}</a>;

function renderMove(onMove: (id: number) => Promise<void> = vi.fn(async () => {})) {
  const onDone = vi.fn();
  const onRunning = vi.fn();
  const utils = render(
    <MoveProposalCard
      proposal={MOVE}
      renderRef={renderRef}
      renderPath={renderPath}
      onMove={onMove}
      onRunning={onRunning}
      onDone={onDone}
    />,
  );
  return { onMove, onDone, onRunning, ...utils };
}

/** The rows' checkboxes (the header's "Select all changes" is left out). */
const boxes = () => (screen.getAllByRole("checkbox") as HTMLInputElement[]).filter((b) => b.closest("tbody"));
const tableRows = (container: Element) => [...container.querySelectorAll("tbody tr")];
const approveBtn = () => screen.getByRole("button", { name: t("preview.approve") });

test("K6: the move card is a table — work item, field, old struck through → new; the root iteration reads No sprint", () => {
  const { container } = renderMove();
  expect(container.querySelector(".proposal-title")?.textContent).toContain("Iteration");
  expect(container.querySelector(".proposal-title")?.textContent).toContain("path:P\\Sprint 6");
  expect([...container.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual([
    "",
    t("chat.changeItem"),
    t("chat.changeField"),
    t("chat.changeChange"),
    t("chat.changeResult"),
  ]);
  expect(boxes()).toHaveLength(3);
  expect(boxes().every((b) => b.checked)).toBe(true);
  const rows = tableRows(container);
  expect(rows).toHaveLength(3);
  expect(rows[0].textContent).toContain("ref-10");
  expect(rows[0].textContent).toContain("Iteration");
  expect(rows[0].querySelector("del")?.textContent).toBe("Sprint 5");
  expect(rows[0].querySelector(".proposal-new")?.textContent).toBe("Sprint 6");
  expect(rows[2].querySelector("del")?.textContent).toBe(t("chat.noSprint"));
  // One field: no filter pills.
  expect(screen.queryByRole("group", { name: t("chat.changeShow") })).toBeNull();
  // Titles and paths are text, never HTML.
  expect(container.querySelector("b")).toBeNull();
  expect(boxes()[2].getAttribute("aria-label")).toBe("Include #12 Child B <b>x</b>, Iteration");
});

test("K6: the header checkbox selects all changes (and none)", () => {
  renderMove();
  const all = screen.getByRole("checkbox", { name: t("chat.changeSelectAll") }) as HTMLInputElement;
  expect(all.checked).toBe(true);
  fireEvent.click(boxes()[1]);
  expect(all.checked).toBe(false);
  fireEvent.click(all);
  expect(boxes().every((b) => b.checked)).toBe(true);
  fireEvent.click(all);
  expect(boxes().every((b) => !b.checked)).toBe(true);
  expect(approveBtn().hasAttribute("disabled")).toBe(true);
});

test("no write without Apply", () => {
  const { onMove } = renderMove();
  fireEvent.click(boxes()[0]);
  expect(onMove).not.toHaveBeenCalled();
});

test("Apply writes only the checked work items, one at a time", async () => {
  const order: string[] = [];
  const onMove = vi.fn(async (id: number) => {
    order.push(`start ${id}`);
    await Promise.resolve();
    order.push(`end ${id}`);
  });
  const { onDone } = renderMove(onMove);
  fireEvent.click(boxes()[1]); // uncheck #11
  fireEvent.click(approveBtn());
  await waitFor(() => expect(onDone).toHaveBeenCalledWith(2, 0, [10, 12]));
  expect(onMove.mock.calls.map((c) => c[0])).toEqual([10, 12]);
  expect(order).toEqual(["start 10", "end 10", "start 12", "end 12"]);
});

test("outcome per row: ✓ or Failed · ADO's message; the footer sums up with the first reason", async () => {
  const onMove = vi.fn(async (id: number) => {
    if (id === 11) throw new Error("Iteration: TF401320 invalid path");
  });
  const { onDone, container } = renderMove(onMove);
  fireEvent.click(approveBtn());
  await waitFor(() => expect(onDone).toHaveBeenCalledWith(2, 1, [10, 12]));
  const result = (r: number) => tableRows(container)[r].lastElementChild!;
  expect(result(0).textContent).toBe("✓");
  expect(result(1).textContent).toBe(fill(t("chat.changeFailed"), { error: "Iteration: TF401320 invalid path" }));
  expect(result(1).className).toBe("is-bad");
  expect(result(2).textContent).toBe("✓");
  expect(screen.getByRole("status").textContent).toBe(
    `${fill(t("chat.changeSum"), { done: 2, failed: 1 })} — #11 Child A: Iteration: TF401320 invalid path`,
  );
  // Done: no buttons left, nothing can run again.
  expect(screen.queryByRole("button", { name: t("preview.approve") })).toBeNull();
});

test("locked while running: a double click doesn't write twice, checkboxes and buttons disabled", async () => {
  let release!: () => void;
  const onMove = vi.fn(() => new Promise<void>((r) => (release = r)));
  const { onRunning } = renderMove(onMove);
  fireEvent.click(approveBtn());
  fireEvent.click(approveBtn());
  await waitFor(() => expect(onMove).toHaveBeenCalledTimes(1));
  expect(onRunning).toHaveBeenCalledWith(true);
  expect(boxes().every((b) => b.disabled)).toBe(true);
  expect(approveBtn().hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("button", { name: t("chat.reject") }).hasAttribute("disabled")).toBe(true);
  release();
  await waitFor(() => expect(onMove).toHaveBeenCalledTimes(2));
  release();
  await waitFor(() => expect(onMove).toHaveBeenCalledTimes(3));
  release();
  await waitFor(() => expect(onRunning).toHaveBeenLastCalledWith(false));
});

test("nothing checked → Apply disabled; Discard collapses without writing", () => {
  const { onMove, container } = renderMove();
  for (const b of boxes()) fireEvent.click(b);
  expect(approveBtn().hasAttribute("disabled")).toBe(true);
  fireEvent.click(approveBtn());
  fireEvent.click(screen.getByRole("button", { name: t("chat.reject") }));
  expect(container.textContent).toContain(t("chat.proposalRejected"));
  expect(onMove).not.toHaveBeenCalled();
});

// --- Link ---

function renderLink(proposal: LinkProposal, onApply: () => Promise<void> = vi.fn(async () => {})) {
  const onDone = vi.fn();
  const onRunning = vi.fn();
  const utils = render(
    <LinkProposalCard proposal={proposal} renderRef={renderRef} onApply={onApply} onRunning={onRunning} onDone={onDone} />,
  );
  return { onApply, onDone, onRunning, ...utils };
}

test.each([
  [{ sourceId: 2, targetId: 7, type: "child", action: "add" }, "Link ref-7 → child of ref-2"],
  [{ sourceId: 7, targetId: 2, type: "parent", action: "add" }, "Link ref-7 → child of ref-2"],
  [{ sourceId: 3, targetId: 4, type: "related", action: "add" }, "Link ref-3 → related to ref-4"],
  [{ sourceId: 2, targetId: 7, type: "child", action: "remove" }, "Remove link ref-7 → child of ref-2"],
] as const)("the link card's heading shows who becomes child/related (%o)", (p, title) => {
  const { container } = renderLink(p);
  expect(container.querySelector(".proposal-title")?.textContent?.replace(/\s+/g, " ")).toBe(`${t("chat.aiSuggestion")} · ${title}`);
});

test("link: no write without Apply; Apply writes once and collapses with ✓", async () => {
  const { onApply, onDone, container } = renderLink({ sourceId: 2, targetId: 7, type: "child", action: "add" });
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(approveBtn());
  fireEvent.click(approveBtn());
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(container.querySelector(".proposal.is-done")?.textContent).toContain("✓");
});

test("link: an error shows in the card and Apply can be tried again", async () => {
  const onApply = vi.fn(async () => {
    throw new Error("Link: The relation already exists.");
  });
  const { onDone, onRunning } = renderLink({ sourceId: 3, targetId: 4, type: "related", action: "add" }, onApply);
  fireEvent.click(approveBtn());
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Link: The relation already exists."));
  expect(onDone).not.toHaveBeenCalled();
  expect(onRunning).toHaveBeenLastCalledWith(false);
  fireEvent.click(approveBtn());
  await waitFor(() => expect(onApply).toHaveBeenCalledTimes(2));
});

test("link: Discard collapses without writing", () => {
  const { onApply, container } = renderLink({ sourceId: 3, targetId: 4, type: "related", action: "add" });
  fireEvent.click(screen.getByRole("button", { name: t("chat.reject") }));
  expect(container.textContent).toContain(t("chat.proposalRejected"));
  expect(onApply).not.toHaveBeenCalled();
});

// --- Iteration/area in the field card ---

test("the field card for iteration: 'AI suggestion · Iteration on #N', current is read once, current → new as path links", async () => {
  const onReadCurrent = vi.fn(async () => "P\\Sprint 5");
  const { container } = render(
    <FieldProposalCard
      proposal={{ workItemId: 5, field: "System.IterationPath", newValue: "P\\Sprint 6" }}
      status="idle"
      renderRef={renderRef}
      renderPath={renderPath}
      onApprove={vi.fn()}
      onReject={vi.fn()}
      onReadCurrent={onReadCurrent}
    />,
  );
  expect(container.querySelector(".proposal-title")?.textContent?.replace(/\s+/g, " ")).toBe(
    `${t("chat.aiSuggestion")} · Iteration on ref-5`,
  );
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe("path:P\\Sprint 5"));
  expect(onReadCurrent).toHaveBeenCalledTimes(1);
  expect(onReadCurrent).toHaveBeenCalledWith(5, "System.IterationPath");
  expect(container.querySelector(".proposal-change strong")?.textContent).toBe("path:P\\Sprint 6");
});

test("the field card for area: the heading says Area", () => {
  const { container } = render(
    <FieldProposalCard
      proposal={{ workItemId: 5, field: "System.AreaPath", newValue: "P\\Web" }}
      status="idle"
      renderRef={renderRef}
      onApprove={vi.fn()}
      onReject={vi.fn()}
    />,
  );
  expect(container.querySelector(".proposal-title")?.textContent).toContain("Area");
  // Without renderPath: the path as text.
  expect(container.querySelector(".proposal-change strong")?.textContent).toBe("P\\Web");
});
