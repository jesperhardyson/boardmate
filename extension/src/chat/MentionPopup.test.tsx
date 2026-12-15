import { test, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/preact";
import { MentionPopup } from "./MentionPopup";

const ICON = "data:image/svg+xml;base64,PHN2Zy8+";

test("the # rows show the type's icon from the project's appearance", () => {
  const refs = new Map([[42, { id: 42, title: "Export", type: "Feature", state: "Active" }]]);
  const { container } = render(
    <MentionPopup
      listId="l"
      label="Work items"
      trigger="#"
      query=""
      refs={refs}
      active={0}
      appearanceFor={(type) => (type === "Feature" ? { name: "Feature", color: "773b93", iconDataUri: ICON, states: {} } : undefined)}
      onOptions={vi.fn()}
      onPick={vi.fn()}
    />,
  );
  screen.getByRole("option", { name: /#42 Export/ });
  expect(container.querySelector("img.mention-type-icon")?.getAttribute("src")).toBe(ICON);
});

type Ref = { id: number; title: string; type: string; state: string };
const base = { listId: "l", label: "Suggestions", refs: new Map<number, Ref>(), active: 0, onOptions: vi.fn(), onPick: vi.fn() };
function pending<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("#: shows \"Searching work items…\" right away (role=status) until the matches arrive", async () => {
  const p = pending<Ref[]>();
  render(<MentionPopup {...base} trigger="#" query="exp" suggest={() => p.promise} />);
  expect(screen.getByRole("status").textContent).toBe("Searching work items…");
  p.resolve([{ id: 7, title: "Export", type: "Bug", state: "New" }]);
  await screen.findByRole("option", { name: /#7 Export/ });
  expect(screen.queryByText("Searching work items…")).toBeNull();
});

test("@: shows \"Searching people…\" while the search is in progress", () => {
  render(<MentionPopup {...base} trigger="@" query="ann" suggestPeople={() => new Promise(() => {})} />);
  expect(screen.getByRole("status").textContent).toBe("Searching people…");
});

test("an empty response gives \"No results\"", async () => {
  render(<MentionPopup {...base} trigger="#" query="zz" suggest={async () => []} />);
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("No results"));
  expect(screen.queryByRole("option")).toBeNull();
});

test("an error in the search gives an understandable message, not an empty box", async () => {
  render(<MentionPopup {...base} trigger="@" query="ann" suggestPeople={() => Promise.reject(new Error("503"))} />);
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Search isn't working right now"));
});

test("#: without a search term and without the conversation's work items a hint is shown", () => {
  render(<MentionPopup {...base} trigger="#" query="" suggest={vi.fn()} />);
  expect(screen.getByRole("status").textContent).toBe("Type an ID or a word to search");
});

test("without a search function and without rows nothing is shown (as before)", () => {
  const { container } = render(<MentionPopup {...base} trigger="#" query="x" />);
  expect(container.innerHTML).toBe("");
});

test("an old response never overwrites a newer one, and the loading state follows the latest query", async () => {
  const first = pending<Ref[]>();
  const second = pending<Ref[]>();
  const suggest = vi.fn((q: string) => (q === "a" ? first.promise : second.promise));
  const { rerender } = render(<MentionPopup {...base} trigger="#" query="a" suggest={suggest} />);
  await waitFor(() => expect(suggest).toHaveBeenCalledWith("a"));
  rerender(<MentionPopup {...base} trigger="#" query="ab" suggest={suggest} />);
  await waitFor(() => expect(suggest).toHaveBeenCalledWith("ab"));
  second.resolve([{ id: 2, title: "Newer", type: "Bug", state: "New" }]);
  await screen.findByRole("option", { name: /#2 Newer/ });
  first.resolve([{ id: 1, title: "Old", type: "Bug", state: "New" }]);
  await new Promise((r) => setTimeout(r, 10));
  expect(screen.queryByRole("option", { name: /Old/ })).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});

test("an old error doesn't overwrite the newer query's loading state", async () => {
  const first = pending<Ref[]>();
  const suggest = vi.fn((q: string) => (q === "a" ? first.promise : new Promise<Ref[]>(() => {})));
  const { rerender } = render(<MentionPopup {...base} trigger="#" query="a" suggest={suggest} />);
  await waitFor(() => expect(suggest).toHaveBeenCalledWith("a"));
  rerender(<MentionPopup {...base} trigger="#" query="ab" suggest={suggest} />);
  first.reject(new Error("old"));
  await new Promise((r) => setTimeout(r, 10));
  expect(screen.getByRole("status").textContent).toBe("Searching work items…");
});
