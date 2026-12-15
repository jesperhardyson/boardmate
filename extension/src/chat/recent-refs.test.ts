import { test, expect } from "vitest";
import type { WorkItemRef } from "@boardmate/shared";
import { recentRefs } from "./recent-refs";

const ref = (id: number, title = `T${id}`, type = "Task"): WorkItemRef => ({ id, title, type, state: "New" });
const map = (...refs: WorkItemRef[]) => new Map(refs.map((r) => [r.id, r]));

test("the most recently mentioned work items, newest first — both the user's and the assistant's turns", () => {
  const history = [
    { role: "user" as const, content: "show #1" },
    { role: "assistant" as const, content: "- #2\n- #3" },
    { role: "user" as const, content: "and #4?" },
  ];
  expect(recentRefs(history, map(ref(1), ref(2), ref(3), ref(4))).map((r) => r.id)).toEqual([4, 3, 2, 1]);
});

test("only work items in the refs map, unique, at most 5, and only id/title/type", () => {
  const history = [
    { role: "assistant" as const, content: "#1 #2 #3 #4 #5 #6 #7" },
    { role: "user" as const, content: "#9 and #7 again" },
  ];
  const out = recentRefs(history, map(...[1, 2, 3, 4, 5, 6, 7].map((id) => ref(id))));
  expect(out.map((r) => r.id)).toEqual([7, 6, 5, 4, 3]);
  expect(out[0]).toEqual({ id: 7, title: "T7", type: "Task" });
});

test("ignores #id inside words and HTML entities; an empty title doesn't count", () => {
  const history = [{ role: "assistant" as const, content: "C#1 &#2; x#3 #4 #5" }];
  expect(recentRefs(history, map(ref(1), ref(2), ref(3), ref(4), ref(5, " ")))).toEqual([
    { id: 4, title: "T4", type: "Task" },
  ]);
});

test("title and type are clipped to the engine's limits (120/60)", () => {
  const out = recentRefs([{ content: "#1" }], map(ref(1, "t".repeat(300), "T".repeat(100))));
  expect(out[0].title).toHaveLength(120);
  expect(out[0].type).toHaveLength(60);
});

test("no mentioned work items → empty list", () => {
  expect(recentRefs([{ content: "hi" }], map(ref(1)))).toEqual([]);
});
