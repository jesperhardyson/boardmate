import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import { FieldProposalCard, htmlToText, type ChatProposal, type FieldProposalStatus } from "./FieldProposalCard";
import { t } from "../i18n/en-chat-lazy";

const replace: ChatProposal = { workItemId: 1, field: "System.Description", newValue: "New sign-in flow 🦆" };
const append: ChatProposal = { workItemId: 1, field: "System.Description", newValue: "Anna was here", mode: "append" };

function renderCard(
  over: Partial<{
    proposal: ChatProposal;
    status: FieldProposalStatus;
    error: string | null;
    onReadCurrent: (id: number, field: string) => Promise<string | { value: string; rev?: number }>;
  }> = {},
) {
  const onApprove = vi.fn();
  const onReject = vi.fn();
  const renderRef = vi.fn((id: number, key: string) => <span key={key}>{`ref-${id}`}</span>);
  const utils = render(
    <FieldProposalCard
      proposal={over.proposal ?? replace}
      status={over.status ?? "idle"}
      error={over.error ?? null}
      renderRef={renderRef}
      onApprove={onApprove}
      onReject={onReject}
      onReadCurrent={"onReadCurrent" in over ? over.onReadCurrent : undefined}
    />,
  );
  return { onApprove, onReject, renderRef, ...utils };
}

test("the card is part of the assistant's turn: an assistant message without an avatar of its own (X1)", () => {
  const { container } = renderCard();
  const msg = container.querySelector('.msg[data-role="assistant"]');
  expect(msg).not.toBeNull();
  expect(msg!.querySelector("img.msg-avatar")).toBeNull();
  expect(msg!.querySelector(".proposal")).not.toBeNull();
});

test.each([
  ["System.Description", "AI suggestion · Description on ref-1"],
  ["Microsoft.VSTS.Common.AcceptanceCriteria", "AI suggestion · Acceptance criteria on ref-1"],
  ["Microsoft.VSTS.TCM.ReproSteps", "AI suggestion · Repro steps on ref-1"],
])("the heading has the field's display name and the work item's chip (%s)", (field, expected) => {
  const { container, renderRef } = renderCard({ proposal: { ...replace, field } });
  expect(container.querySelector("h3")?.textContent).toBe(expected);
  expect(renderRef).toHaveBeenCalledWith(1, expect.any(String));
  expect(container.textContent).not.toContain(field); // never the reference name
});

test("Replace mode: badge 'Replace', the row 'The current content will be removed.' and the new value as a quote", () => {
  const { container } = renderCard();
  const badge = screen.getByText(t("chat.modeReplace"));
  expect(badge.className).toContain("proposal-badge");
  expect(badge.className).toContain("is-replace");
  expect(screen.getByText(t("chat.proposalReplaceNote"))).toBeTruthy();
  expect(container.querySelector("blockquote")?.textContent).toBe("New sign-in flow 🦆");
  expect(screen.queryByText(t("chat.modeAppend"))).toBeNull();
});

test("Append mode: neutral badge, muted row for existing content and a highlighted addition", () => {
  const { container } = renderCard({ proposal: append });
  const badge = screen.getByText(t("chat.modeAppend"));
  expect(badge.className).toContain("proposal-badge");
  expect(badge.className).not.toContain("is-replace");
  expect(screen.queryByText(t("chat.proposalReplaceNote"))).toBeNull();
  expect(screen.getByText(t("chat.existingContent")).className).toContain("proposal-tone");
  const addition = screen.getByRole("group", { name: t("chat.additionLabel") });
  expect(addition.className).toContain("proposal-addition");
  expect(addition.textContent).toContain("+");
  expect(addition.textContent).toContain("Anna was here");
  expect(container.querySelector("blockquote")).toBeNull();
  // Append has no "Show current" (existing content is kept).
  expect(screen.queryByRole("button", { name: t("chat.showCurrent") })).toBeNull();
});

test("the suggestion's value shows as text, never as HTML", () => {
  const { container } = renderCard({ proposal: { ...replace, newValue: "<b>bold</b><img src=x onerror=alert(1)>" } });
  expect(container.querySelector("blockquote")?.textContent).toBe("<b>bold</b><img src=x onerror=alert(1)>");
  expect(container.querySelector("blockquote b, blockquote img")).toBeNull();
});

test("HTML field: the preview shows the formatting as written (lists, bold, paragraphs), never raw markdown", () => {
  const { container } = renderCard({ proposal: { ...replace, newValue: "Intro with **bold** text\n\n- one\n- *two*\n\n1. step\n\n[image 1]" } });
  const quote = container.querySelector("blockquote")!;
  expect(quote.querySelector("strong")?.textContent).toBe("bold");
  expect([...quote.querySelectorAll("ul > li")].map((li) => li.textContent)).toEqual(["one", "two"]);
  expect(quote.querySelector("ul em")?.textContent).toBe("two");
  expect(quote.querySelector("ol > li")?.textContent).toBe("step");
  expect(quote.textContent).not.toContain("**");
  // The image marker becomes a badge, never an image.
  expect(quote.querySelector(".img-chip")?.textContent).toBe("Image 1");
  expect(quote.querySelector("img")).toBeNull();
});

test("HTML field, Append: the addition shows formatted; the title (plain text) shows markdown as text", () => {
  const { container, unmount } = renderCard({ proposal: { ...append, newValue: "- a\n- **b**" } });
  const addition = screen.getByRole("group", { name: t("chat.additionLabel") });
  expect([...addition.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["a", "b"]);
  expect(container.querySelector(".proposal-addition strong")?.textContent).toBe("b");
  unmount();
  // An addition gets no images (the markers are removed on write): no badge.
  const { container: c2, unmount: u2 } = renderCard({ proposal: { ...append, newValue: "Text\n\n[image 1]" } });
  expect(c2.querySelector(".img-chip")).toBeNull();
  u2();
  renderCard({ proposal: { workItemId: 1, field: "System.Title", newValue: "**New** title" } });
  screen.getByDisplayValue("**New** title");
});

test("Show current loads only on click and shows the field's HTML as struck-through text", async () => {
  const w = window as unknown as { __pwned?: boolean };
  delete w.__pwned;
  const onReadCurrent = vi.fn(
    async () => '<p>old <b>text</b></p><script>window.__pwned = true</script><img src="x" onerror="window.__pwned = true">',
  );
  const { container } = renderCard({ onReadCurrent });
  expect(onReadCurrent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  expect(onReadCurrent).toHaveBeenCalledWith(1, "System.Description");
  const current = await screen.findByRole("group", { name: t("chat.currentLabel") });
  const del = current.querySelector("del");
  // The image shows as a badge where it is, never as <img>.
  expect(del?.textContent).toBe("old text\n\nImage 1");
  expect(container.querySelector(".proposal b, .proposal script, .proposal img:not(.msg-avatar)")).toBeNull();
  // Current is above the new value.
  const quote = container.querySelector("blockquote")!;
  expect(current.compareDocumentPosition(quote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await new Promise((r) => setTimeout(r, 10));
  expect(w.__pwned).toBeUndefined();
});

test("Show current reads again on every open: a field changed between opens gives a new value (H5)", async () => {
  let live = "<p>first</p>";
  const onReadCurrent = vi.fn(async () => live);
  renderCard({ onReadCurrent });
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  expect((await screen.findByRole("group", { name: t("chat.currentLabel") })).textContent).toContain("first");
  fireEvent.click(screen.getByRole("button", { name: t("chat.hideCurrent") }));
  await waitFor(() => expect(screen.queryByRole("group", { name: t("chat.currentLabel") })).toBeNull());
  live = "<p>second</p>";
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  await waitFor(() =>
    expect(screen.getByRole("group", { name: t("chat.currentLabel") }).textContent).toContain("second"),
  );
  expect(onReadCurrent).toHaveBeenCalledTimes(2);
});

test("two quick clicks on Show current read only once while the read is in progress (H5)", async () => {
  let resolve!: (html: string) => void;
  const onReadCurrent = vi.fn(() => new Promise<string>((r) => (resolve = r)));
  renderCard({ onReadCurrent });
  const btn = screen.getByRole("button", { name: t("chat.showCurrent") });
  btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(onReadCurrent).toHaveBeenCalledTimes(1);
  resolve("<p>x</p>");
  await screen.findByRole("group", { name: t("chat.currentLabel") });
});

test("the error row on a failed load has role=alert, hides when Show current closes and the next open tries again (H5)", async () => {
  const onReadCurrent = vi
    .fn<() => Promise<string>>()
    .mockRejectedValueOnce(new Error("403"))
    .mockResolvedValueOnce("<p>it worked now</p>");
  renderCard({ onReadCurrent });
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toBe(t("chat.currentFailed"));
  fireEvent.click(screen.getByRole("button", { name: t("chat.hideCurrent") }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  expect((await screen.findByRole("group", { name: t("chat.currentLabel") })).textContent).toContain("it worked now");
  expect(screen.queryByRole("alert")).toBeNull();
});

test("long current content is clipped at 600 characters with Show more", async () => {
  const long = "a".repeat(700);
  renderCard({ onReadCurrent: async () => `<p>${long}</p>` });
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  const current = await screen.findByRole("group", { name: t("chat.currentLabel") });
  expect(current.querySelector("del")!.textContent).toBe(`${"a".repeat(600)}…`);
  fireEvent.click(screen.getByRole("button", { name: t("chat.showMore") }));
  await waitFor(() => expect(current.querySelector("del")!.textContent).toBe(long));
  expect(screen.queryByRole("button", { name: t("chat.showMore") })).toBeNull();
});

test("an empty current field shows as 'The field is empty.'", async () => {
  renderCard({ onReadCurrent: async () => "" });
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  expect(await screen.findByText(t("chat.currentEmpty"))).toBeTruthy();
});

test("error loading current: a short error row; Apply can be clicked but doesn't write without a read (K2)", async () => {
  const { onApprove } = renderCard({ onReadCurrent: async () => Promise.reject(new Error("403")) });
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  expect(await screen.findByText(t("chat.currentFailed"))).toBeTruthy();
  const approve = screen.getByRole("button", { name: t("preview.approve") }) as HTMLButtonElement;
  expect(approve.disabled).toBe(false);
  fireEvent.click(approve);
  // Replace in a rich field always reads on approval; if it fails nothing is written.
  await waitFor(() => expect(approve.disabled).toBe(false));
  expect(onApprove).not.toHaveBeenCalled();
  expect(screen.getByText(t("chat.currentFailed"))).toBeTruthy();
});

test("without onReadCurrent no Show current is shown", () => {
  renderCard();
  expect(screen.queryByRole("button", { name: t("chat.showCurrent") })).toBeNull();
});

test("the buttons are Apply (primary) and Discard (ghost); Discard never applies", () => {
  const { onApprove, onReject } = renderCard();
  const approve = screen.getByRole("button", { name: t("preview.approve") });
  const reject = screen.getByRole("button", { name: t("chat.reject") });
  expect(approve.className).toContain("btn-primary");
  expect(reject.className).toContain("btn-ghost");
  expect(t("chat.reject")).toBe("Discard");
  fireEvent.click(reject);
  expect(onReject).toHaveBeenCalledOnce();
  expect(onApprove).not.toHaveBeenCalled();
});

test("while writing: the buttons are locked and a spinner shows", () => {
  const { container } = renderCard({ status: "applying" });
  expect((screen.getByRole("button", { name: t("preview.approve") }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: t("chat.reject") }) as HTMLButtonElement).disabled).toBe(true);
  expect(container.querySelector(".dt-spinner")).not.toBeNull();
});

test("an error from the write shows in the card and Apply can be tried again", () => {
  const { onApprove } = renderCard({ error: "couldn't write the field (500)" });
  expect(screen.getByRole("alert").textContent).toBe("couldn't write the field (500)");
  fireEvent.click(screen.getByRole("button", { name: t("preview.approve") }));
  expect(onApprove).toHaveBeenCalledOnce();
});

test.each([
  ["replace" as const, replace, "✓ Description updated on"],
  ["append" as const, append, "✓ Added to the description on"],
])("applied (%s): the card stays in place with the outcome and a chip in its header, without buttons (X5)", (_m, proposal, line) => {
  const { container } = renderCard({ proposal, status: "applied" });
  const done = container.querySelector(".proposal-head .proposal-outcome")!;
  expect(done.textContent).toBe(`${line} ref-1`);
  expect(done.getAttribute("role")).toBe("status");
  expect(screen.queryByRole("button")).toBeNull();
  // The content stays (what was saved), the badge gives way to the outcome.
  expect(container.querySelector("h3")).not.toBeNull();
  expect(container.querySelector("blockquote, .proposal-addition")).not.toBeNull();
  expect(container.querySelector(".proposal-badge")).toBeNull();
  expect(container.querySelector(".proposal.is-done")).not.toBeNull();
});

test("discarded: the card stays greyed with 'Discarded' in its header, without buttons (X5)", () => {
  const { container } = renderCard({ status: "rejected" });
  const done = screen.getByText(t("chat.proposalRejected"));
  expect(done.className).toContain("proposal-tone");
  expect(done.closest(".proposal-head")).not.toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  expect(container.querySelector(".proposal.is-rejected")).not.toBeNull();
});

test("AI label in the card's header: 'AI suggestion ·' before the title (K1)", () => {
  const { container } = renderCard();
  const label = screen.getByText(t("chat.aiSuggestion"));
  expect(t("chat.aiSuggestion")).toBe("AI suggestion");
  expect(label.closest("h3")).toBe(container.querySelector(".proposal-head h3"));
  expect(container.querySelector(".proposal-dot")?.getAttribute("aria-hidden")).toBe("true");
});

test("htmlToText: blocks and <br> become line breaks, scripts and styles are removed", () => {
  expect(htmlToText("<div>line 1</div><div>line 2<br>line 3</div><style>p{}</style><script>x()</script>")).toBe(
    "line 1\nline 2\nline 3",
  );
  expect(htmlToText("&lt;b&gt; &amp; text")).toBe("<b> & text");
});

// --- title, tags, state, priority ---

const title: ChatProposal = { workItemId: 1, field: "System.Title", newValue: "New title" };
const tagAdd: ChatProposal = { workItemId: 1, field: "System.Tags", newValue: "Frontend", mode: "add" };
const tagRemove: ChatProposal = { workItemId: 1, field: "System.Tags", newValue: "Old", mode: "remove" };
const state: ChatProposal = {
  workItemId: 1,
  field: "System.State",
  newValue: "Active",
  allowed: ["New", "Active", "Closed"],
};
const priority: ChatProposal = { workItemId: 1, field: "Microsoft.VSTS.Common.Priority", newValue: "1" };

test.each([
  [title, "AI suggestion · Title on ref-1", t("chat.modeReplace")],
  [{ ...title, newValue: "123", mode: "append" as const }, "AI suggestion · Title on ref-1", t("chat.modeAppend")],
  [tagAdd, "AI suggestion · Tags on ref-1", "Add tag"],
  [tagRemove, "AI suggestion · Tags on ref-1", "Remove tag"],
  [state, "AI suggestion · State on ref-1", t("chat.modeReplace")],
  [priority, "AI suggestion · Priority on ref-1", t("chat.modeReplace")],
])("heading and badge per field (%#)", (proposal, heading, badge) => {
  const { container } = renderCard({ proposal });
  expect(container.querySelector("h3")?.textContent).toBe(heading);
  expect(container.querySelector(".proposal-badge")?.textContent).toBe(badge);
  expect(container.textContent).not.toContain(proposal.field);
});

test("title (K2): current struck through → the suggested title highlighted, read when the card shows, as plain text", async () => {
  const onReadCurrent = vi.fn(async () => "a <b>bold</b> title");
  const { container } = renderCard({ proposal: { ...title, newValue: "<i>x</i>" }, onReadCurrent });
  expect(container.querySelector("h3")?.textContent).toBe("AI suggestion · Title on ref-1");
  await waitFor(() => expect(container.querySelector(".proposal-change.is-edit del")?.textContent).toBe("a <b>bold</b> title"));
  expect(onReadCurrent).toHaveBeenCalledOnce();
  const box = container.querySelector(".proposal-change.is-edit input.proposal-new") as HTMLInputElement;
  expect(box.value).toBe("<i>x</i>");
  expect(container.querySelector("i")).toBeNull();
  expect(container.querySelector(".proposal-change b")).toBeNull();
});

test("title (K4): the suggested title is edited in place — a real text field named 'New title'; Apply sends the edited value", async () => {
  const { onApprove } = renderCard({ proposal: title, onReadCurrent: async () => ({ value: "Old", rev: 7 }) });
  await screen.findByText("Old");
  expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
  const box = screen.getByRole("textbox", { name: "New title" }) as HTMLInputElement;
  expect(box.value).toBe(title.newValue);
  fireEvent.input(box, { target: { value: "  New better title " } });
  fireEvent.click(screen.getByText(t("preview.approve")));
  expect(onApprove).toHaveBeenCalledWith(7, "New better title");
});

test.each([
  ["empty", "   "],
  ["too long", "x".repeat(256)],
])("title: an %s edited title can't be applied", async (_label, value) => {
  const { onApprove } = renderCard({ proposal: title });
  fireEvent.input(screen.getByRole("textbox", { name: "New title" }), { target: { value } });
  const approve = screen.getByText(t("preview.approve")) as HTMLButtonElement;
  expect(approve.disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toBe(t("chat.editInvalidTitle"));
  fireEvent.click(approve);
  expect(onApprove).not.toHaveBeenCalled();
});

test("rich text fields have no title field; Append and tags have none either", () => {
  const { unmount } = renderCard();
  expect(screen.queryByRole("textbox", { name: "New title" })).toBeNull();
  unmount();
  renderCard({ proposal: { ...title, mode: "append" } });
  expect(screen.queryByRole("textbox", { name: "New title" })).toBeNull();
});

test.each([
  [tagAdd, "+", "Frontend"],
  [tagRemove, "−", "Old"],
])("tags: the tag shows as text with + or −", (proposal, mark, tag) => {
  const { container } = renderCard({ proposal });
  expect(container.querySelector(".proposal-addition-mark")?.textContent).toBe(mark);
  expect(container.querySelector(".proposal-addition .proposal-value")?.textContent).toBe(tag);
  expect(screen.queryByRole("button", { name: t("chat.showCurrent") })).toBeNull();
});

test.each([
  [state, "System.State", "New", "Active"],
  [priority, "Microsoft.VSTS.Common.Priority", "3", "1"],
])("state/priority: current → new, with one read when the card shows", async (proposal, field, current, next) => {
  const onReadCurrent = vi.fn(async () => current);
  const { container } = renderCard({ proposal, onReadCurrent });
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe(current));
  expect(onReadCurrent).toHaveBeenCalledOnce();
  expect(onReadCurrent).toHaveBeenCalledWith(1, field);
  expect(container.querySelector(".proposal-change strong")?.textContent).toBe(next);
  expect(screen.queryByRole("button", { name: t("chat.showCurrent") })).toBeNull();
});

test("state without known states: no Valid row; without onReadCurrent only the new value", () => {
  const { container } = renderCard({ proposal: { ...state, allowed: undefined } });
  expect(container.textContent).not.toContain("Valid");
  expect(container.querySelector(".proposal-change del")).toBeNull();
  expect(container.querySelector(".proposal-change strong")?.textContent).toBe("Active");
});

test("state: a failed read of current gives an error row, Apply still works", async () => {
  const { onApprove } = renderCard({ proposal: state, onReadCurrent: vi.fn(async () => Promise.reject(new Error("x"))) });
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(t("chat.currentFailed")));
  fireEvent.click(screen.getByRole("button", { name: t("preview.approve") }));
  expect(onApprove).toHaveBeenCalledOnce();
});

test("the card never writes itself: showing and reading current doesn't call onApprove", async () => {
  const onReadCurrent = vi.fn(async () => "New");
  const { onApprove } = renderCard({ proposal: state, onReadCurrent });
  await waitFor(() => expect(onReadCurrent).toHaveBeenCalled());
  expect(onApprove).not.toHaveBeenCalled();
});

test.each([
  [title, "✓ Title updated on ref-1"],
  [{ ...title, mode: "append" as const }, "✓ Title updated on ref-1"],
  [tagAdd, "✓ Added tag Frontend to ref-1"],
  [tagRemove, "✓ Removed tag Old from ref-1"],
  [state, "✓ State updated on ref-1"],
  [priority, "✓ Priority updated on ref-1"],
])("applied per field (%#): collapsed row", (proposal, line) => {
  const { container } = renderCard({ proposal, status: "applied" });
  expect(container.querySelector(".proposal-done")?.textContent).toBe(line);
});

test("ADO's error message from the write shows as text, never as HTML", () => {
  const error = "State: TF401320: <b>Rule</b> <img src=x onerror=alert(1)>";
  const { container } = renderCard({ proposal: state, error });
  expect(screen.getByRole("alert").textContent).toBe(error);
  expect(container.querySelector(".proposal b, .proposal img")).toBeNull();
});

// --- assigned to ---

const assign: ChatProposal = { workItemId: 2, field: "System.AssignedTo", newValue: "asa@contoso.com", displayName: "Asa Oberg" };
const unassign: ChatProposal = { workItemId: 2, field: "System.AssignedTo", newValue: "" };

test("assigned to: heading 'AI suggestion · Assigned to #N', badge Replace, current displayName read when the card shows", async () => {
  const onReadCurrent = vi.fn(async () => "Anna Svensson");
  const { container } = renderCard({ proposal: assign, onReadCurrent });
  expect(container.querySelector(".proposal-title")?.textContent).toBe("AI suggestion · Assigned to ref-2");
  expect(container.querySelector(".proposal-badge")?.textContent).toBe("Replace");
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe("Anna Svensson"));
  expect(onReadCurrent).toHaveBeenCalledOnce();
  expect(onReadCurrent).toHaveBeenCalledWith(2, "System.AssignedTo");
  // New: displayName, with uniqueName muted next to it.
  expect(container.querySelector(".proposal-change strong")?.textContent).toBe("Asa Oberg");
  expect(container.querySelector(".proposal-change span.proposal-tone")?.textContent).toBe("asa@contoso.com");
});

test("assigned to: unassigned now shows as Unassigned", async () => {
  const { container } = renderCard({ proposal: assign, onReadCurrent: vi.fn(async () => "") });
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe("Unassigned"));
});

test("remove assignment: the new value is Unassigned, without uniqueName", async () => {
  const { container } = renderCard({ proposal: unassign, onReadCurrent: vi.fn(async () => "Anna Svensson") });
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe("Anna Svensson"));
  expect(container.querySelector(".proposal-change strong")?.textContent).toBe("Unassigned");
  expect(container.querySelector(".proposal-change span.proposal-tone")).toBeNull();
});

test("assigned to without displayName: uniqueName shows as the name, not twice", () => {
  const { container } = renderCard({ proposal: { ...assign, displayName: undefined } });
  expect(container.querySelector(".proposal-change strong")?.textContent).toBe("asa@contoso.com");
  expect(container.querySelector(".proposal-change span.proposal-tone")).toBeNull();
});

test("assigned to: the name shows as text, never as HTML", () => {
  const { container } = renderCard({ proposal: { ...assign, displayName: "<img src=x onerror=alert(1)>" } });
  expect(container.querySelector("img:not(.msg-avatar)")).toBeNull();
  expect(container.querySelector(".proposal-change strong")?.textContent).toBe("<img src=x onerror=alert(1)>");
});

test.each([
  [assign, "✓ Assigned ref-2 to Asa Oberg"],
  [unassign, "✓ Unassigned ref-2"],
])("assigned to: collapsed row after approval", (proposal, text) => {
  const { container } = renderCard({ proposal, status: "applied" });
  expect(container.querySelector(".proposal-done")?.textContent).toBe(text);
});


// --- Final review K2: Replace in rich fields warns about formatting ---

const approveBtn = (name = t("preview.approve")) => screen.getByRole("button", { name }) as HTMLButtonElement;

test.each([
  ["table", "<table><tr><td>1</td></tr></table>"],
  ["link", '<a href="https://x">x</a>'],
  ["list", "<ul><li>a</li></ul>"],
  ["bold", "<b>important</b>"],
  ["italic", "<i>x</i>"],
  ["heading", "<h2>Step</h2>"],
  ["code", "<pre><code>x</code></pre>"],
])("rich live value (%s): the first Apply reads and warns — no write; the second click writes", async (_n, live) => {
  const onReadCurrent = vi.fn(async () => ({ value: live, rev: 4 }));
  const { onApprove } = renderCard({ onReadCurrent });
  fireEvent.click(approveBtn());
  expect(await screen.findByText(t("chat.richWarning"))).toBeTruthy();
  expect(t("chat.richWarning")).toBe("The field has formatting or links that will be lost if you replace it.");
  expect(onReadCurrent).toHaveBeenCalledWith(1, "System.Description");
  expect(onApprove).not.toHaveBeenCalled();
  fireEvent.click(approveBtn(t("chat.approveAnyway")));
  expect(onApprove).toHaveBeenCalledOnce();
  expect(onApprove).toHaveBeenCalledWith(4, expect.any(String));
  expect(onReadCurrent).toHaveBeenCalledOnce();
});

test.each([
  ["paragraphs", "<p>hi</p><p>bye</p>"],
  ["line break", "line 1<br>line 2"],
  ["div", "<div>text</div>"],
  ["empty", ""],
])("ordinary live value (%s): one click reads and writes, no warning", async (_n, live) => {
  const onReadCurrent = vi.fn(async () => ({ value: live, rev: 6 }));
  const { onApprove } = renderCard({ onReadCurrent });
  fireEvent.click(approveBtn());
  await waitFor(() => expect(onApprove).toHaveBeenCalledWith(6, expect.any(String)));
  expect(screen.queryByText(t("chat.richWarning"))).toBeNull();
});

test("Show current with rich content shows the warning before the write; the first Apply reads again and writes", async () => {
  const onReadCurrent = vi.fn(async () => ({ value: "<p><strong>A</strong></p>", rev: 2 }));
  const { onApprove } = renderCard({ onReadCurrent });
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  expect(await screen.findByText(t("chat.richWarning"))).toBeTruthy();
  expect(onApprove).not.toHaveBeenCalled();
  fireEvent.click(approveBtn());
  await waitFor(() => expect(onApprove).toHaveBeenCalledWith(2, expect.any(String)));
  expect(onReadCurrent).toHaveBeenCalledTimes(2);
});

test("Apply is disabled while the read on approval is in progress (no double click)", async () => {
  let resolve!: (v: { value: string; rev: number }) => void;
  const onReadCurrent = vi.fn(() => new Promise<{ value: string; rev: number }>((r) => (resolve = r)));
  const { onApprove } = renderCard({ onReadCurrent });
  fireEvent.click(approveBtn());
  await waitFor(() => expect(approveBtn().disabled).toBe(true));
  fireEvent.click(approveBtn());
  resolve({ value: "x", rev: 1 });
  await waitFor(() => expect(onApprove).toHaveBeenCalledOnce());
  expect(onReadCurrent).toHaveBeenCalledOnce();
});

test("without onReadCurrent: Replace writes directly as before (no revision)", () => {
  const { onApprove } = renderCard();
  fireEvent.click(approveBtn());
  expect(onApprove).toHaveBeenCalledWith(undefined, expect.any(String));
});

test("Append in a rich field doesn't read on approval and doesn't warn", () => {
  const onReadCurrent = vi.fn(async () => "<img>");
  const { onApprove } = renderCard({ proposal: append, onReadCurrent });
  fireEvent.click(approveBtn());
  expect(onApprove).toHaveBeenCalledOnce();
  expect(onReadCurrent).not.toHaveBeenCalled();
});

// --- Final review K3: the revision from the read when the card was shown ---

test("state: the revision from the read on display is sent with Apply", async () => {
  const onReadCurrent = vi.fn(async () => ({ value: "New", rev: 9 }));
  const { container, onApprove } = renderCard({ proposal: state, onReadCurrent });
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe("New"));
  fireEvent.click(approveBtn());
  expect(onApprove).toHaveBeenCalledWith(9, expect.any(String));
});

test("state: without a revision in the read (or without a read) none is sent — read on approval", async () => {
  const onReadCurrent = vi.fn(async () => "New");
  const { container, onApprove } = renderCard({ proposal: state, onReadCurrent });
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe("New"));
  fireEvent.click(approveBtn());
  expect(onApprove).toHaveBeenCalledWith(undefined, expect.any(String));
});

test("state: a write error reads current again (new revision and new current value)", async () => {
  const onReadCurrent = vi.fn().mockResolvedValueOnce({ value: "New", rev: 9 }).mockResolvedValue({ value: "Resolved", rev: 10 });
  const props = {
    proposal: state,
    renderRef: (id: number) => <span>{`ref-${id}`}</span>,
    onReject: vi.fn(),
    onReadCurrent,
  };
  const onApprove = vi.fn();
  const { container, rerender } = render(<FieldProposalCard {...props} status="idle" error={null} onApprove={onApprove} />);
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe("New"));
  rerender(<FieldProposalCard {...props} status="idle" error={t("chat.itemChanged")} onApprove={onApprove} />);
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe("Resolved"));
  fireEvent.click(approveBtn());
  expect(onApprove).toHaveBeenCalledWith(10, expect.any(String));
});

// --- Final review K1/K4 ---

test("no determined ADO address: the card says so instead of the general read error", async () => {
  renderCard({ proposal: state, onReadCurrent: async () => Promise.reject(new Error(t("chat.noAdoUrl"))) });
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(t("chat.noAdoUrl")));
});

test("uncertain write: the error shows and neither Apply nor Discard can be clicked", () => {
  renderCard({ proposal: append, status: "uncertain", error: t("chat.maybeSaved") });
  expect(screen.getByText("The change may have been saved — check the work item before you try again.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: t("preview.approve") })).toBeNull();
  expect(screen.queryByRole("button", { name: t("chat.reject") })).toBeNull();
});

// --- State is chosen among the allowed values (chat cards) ---

test("at most 6 allowed states show as buttons; the chosen state is sent on Apply", () => {
  const { onApprove } = renderCard({ proposal: state });
  const group = screen.getByRole("radiogroup");
  expect([...group.querySelectorAll('[role="radio"]')].map((b) => b.textContent)).toEqual(["New", "Active", "Closed"]);
  expect(screen.getByRole("radio", { name: "Active" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(screen.getByRole("radio", { name: "Closed" }));
  fireEvent.click(screen.getByText(t("preview.approve")));
  expect(onApprove).toHaveBeenCalledWith(undefined, "Closed");
});

test("more than 6 allowed states show as a combobox without a free value", () => {
  const allowed = ["S1", "S2", "S3", "S4", "S5", "S6", "S7"];
  const { onApprove } = renderCard({ proposal: { ...state, newValue: "S1", allowed } });
  expect(screen.queryByRole("radiogroup")).toBeNull();
  const box = screen.getByRole("combobox");
  fireEvent.input(box, { target: { value: "Made-up" } });
  fireEvent.blur(box);
  fireEvent.click(screen.getByText(t("preview.approve")));
  expect(onApprove).toHaveBeenCalledWith(undefined, "S1");
});

test("without allowed: no picker, Apply sends the suggestion's value", () => {
  const { onApprove } = renderCard({ proposal: { ...state, allowed: undefined } });
  expect(screen.queryByRole("radiogroup")).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.click(screen.getByText(t("preview.approve")));
  expect(onApprove).toHaveBeenCalledWith(undefined, "Active");
});

import { CheckedFieldCard } from "./FieldProposalCard";

test("CheckedFieldCard: an edited title replaces the suggestion's value (normalized) in what's written", () => {
  const onApprove = vi.fn();
  render(
    <CheckedFieldCard
      proposal={{ workItemId: 1, field: "System.Title", newValue: "Old suggestion" }}
      status="idle"
      renderRef={(id) => <span>{`ref-${id}`}</span>}
      onApprove={onApprove}
      onReject={vi.fn()}
    />,
  );
  fireEvent.input(screen.getByRole("textbox", { name: "New title" }), { target: { value: "  New   title " } });
  fireEvent.click(screen.getByText(t("preview.approve")));
  expect(onApprove.mock.calls[0][1]).toEqual(expect.objectContaining({ field: "System.Title", newValue: "New title" }));
});

const IMG_1 = '<img src="https://ado/_apis/wit/attachments/1?fileName=a.png">';
const IMG_2 = '<img src="https://ado/_apis/wit/attachments/2?fileName=b.png">';
const withImage: ChatProposal = { workItemId: 1, field: "System.Description", newValue: "New text\n[image 1]" };

test("images that come along (markers in the suggestion): one click writes, no warning, the badge shows", async () => {
  const onReadCurrent = vi.fn(async () => ({ value: `<p>a</p>${IMG_1}`, rev: 3 }));
  const { onApprove, container } = renderCard({ proposal: withImage, onReadCurrent });
  expect(container.querySelector(".proposal-quote .img-chip")?.textContent).toBe("Image 1");
  expect(container.querySelector(".proposal-quote")?.textContent).not.toContain("[image");
  fireEvent.click(approveBtn());
  await waitFor(() => expect(onApprove).toHaveBeenCalledWith(3, withImage.newValue));
  expect(screen.queryByText(t("chat.richWarning"))).toBeNull();
  expect(screen.queryByText(/will be lost if you apply the suggestion/)).toBeNull();
});

test("images that are lost: the first Apply warns with a count, the second click writes", async () => {
  const onReadCurrent = vi.fn(async () => ({ value: `<p>a</p>${IMG_1}${IMG_2}`, rev: 5 }));
  const { onApprove } = renderCard({ proposal: withImage, onReadCurrent });
  fireEvent.click(approveBtn());
  expect(await screen.findByText("1 image will be lost if you apply the suggestion.")).toBeTruthy();
  expect(screen.queryByText(t("chat.richWarning"))).toBeNull();
  expect(onApprove).not.toHaveBeenCalled();
  fireEvent.click(approveBtn(t("chat.approveAnyway")));
  expect(onApprove).toHaveBeenCalledWith(5, withImage.newValue);
});

test("a suggestion without markers in a field with two images: the warning says 2 images", async () => {
  const onReadCurrent = vi.fn(async () => ({ value: `${IMG_1}<p>a</p>${IMG_2}`, rev: 5 }));
  renderCard({ onReadCurrent });
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  expect(await screen.findByText("2 images will be lost if you apply the suggestion.")).toBeTruthy();
  // The current content shows badges where the images are.
  const current = screen.getByRole("group", { name: t("chat.currentLabel") });
  expect([...current.querySelectorAll(".img-chip")].map((c) => c.textContent)).toEqual(["Image 1", "Image 2"]);
});

test("formatting beyond the images still warns (K2)", async () => {
  const onReadCurrent = vi.fn(async () => ({ value: `<p><b>a</b></p>${IMG_1}`, rev: 5 }));
  renderCard({ proposal: withImage, onReadCurrent });
  fireEvent.click(approveBtn());
  expect(await screen.findByText(t("chat.richWarning"))).toBeTruthy();
  expect(screen.queryByText(/will be lost if you apply the suggestion/)).toBeNull();
});

test("a shown formatting warning isn't enough when images are lost only on Apply", async () => {
  let live = "<p><b>a</b></p>";
  const onReadCurrent = vi.fn(async () => ({ value: live, rev: 5 }));
  const { onApprove } = renderCard({ proposal: withImage, onReadCurrent });
  fireEvent.click(screen.getByRole("button", { name: t("chat.showCurrent") }));
  expect(await screen.findByText(t("chat.richWarning"))).toBeTruthy();
  live = `<p><b>a</b></p>${IMG_1}${IMG_2}`;
  fireEvent.click(approveBtn());
  expect(await screen.findByText("1 image will be lost if you apply the suggestion.")).toBeTruthy();
  expect(onApprove).not.toHaveBeenCalled();
  fireEvent.click(approveBtn(t("chat.approveAnyway")));
  expect(onApprove).toHaveBeenCalledWith(5, withImage.newValue);
});

test("K2: a text field shows Current | Suggested side by side; Current loads on demand", async () => {
  const onReadCurrent = vi.fn(async () => "<p>Old text</p>");
  const { container } = renderCard({ onReadCurrent });
  const cols = [...container.querySelectorAll(".proposal-diff > .proposal-diff-col")];
  expect(cols.map((c) => c.querySelector(".proposal-diff-label")?.textContent)).toEqual([t("chat.currentCol"), t("chat.suggestedCol")]);
  expect(cols[1]!.querySelector("blockquote")?.textContent).toBe("New sign-in flow 🦆");
  expect(onReadCurrent).not.toHaveBeenCalled();
  fireEvent.click(within(cols[0] as HTMLElement).getByRole("button", { name: t("chat.showCurrent") }));
  await waitFor(() => expect(cols[0]!.querySelector(".proposal-current del")?.textContent).toBe("Old text"));
});

test("K2: a short field shows old (struck through) → new (highlighted)", async () => {
  const { container } = renderCard({ proposal: state, onReadCurrent: async () => "New" });
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe("New"));
  expect(container.querySelector(".proposal-change strong.proposal-new")?.textContent).toBe("Active");
});
