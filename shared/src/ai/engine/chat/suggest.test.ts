import { describe, expect, test, vi } from "vitest";
import { findPeopleSuggestions, findWorkItemSuggestions, SuggestionsFailed, type ToolExec } from "./suggest";
import type { ToolResult } from "./tool-common";

const ref = (id: number) => ({ id, title: `T${id}`, type: "Task", state: "New" });
const ok = (refs: ReturnType<typeof ref>[]): ToolResult => ({ ok: true, content: "{}", refs });
const failed: ToolResult = { ok: false, content: "error" };

/** Answers per tool name; a function answer may throw. */
function execOf(answers: Record<string, ToolResult | (() => ToolResult)>) {
  return vi.fn<ToolExec>(async (name) => {
    const a = answers[name];
    if (!a) throw new Error(`unexpected tool ${name}`);
    return typeof a === "function" ? a() : a;
  });
}

describe("findWorkItemSuggestions", () => {
  test("text gives the project's search, at most 8", async () => {
    const exec = execOf({ search_work_items: ok(Array.from({ length: 10 }, (_, i) => ref(i + 1))) });
    expect(await findWorkItemSuggestions("login", exec)).toHaveLength(8);
    expect(exec).toHaveBeenCalledWith("search_work_items", JSON.stringify({ text: "login", top: 8 }));
  });

  test("digits give the exact item first, then the search without duplicates", async () => {
    const exec = execOf({ get_work_item: ok([ref(5)]), search_work_items: ok([ref(5), ref(7)]) });
    expect((await findWorkItemSuggestions("5", exec)).map((r) => r.id)).toEqual([5, 7]);
  });

  test("an exact item outside the project is not offered", async () => {
    const exec = execOf({ get_work_item: { ok: false, content: "#5 is not in this project" }, search_work_items: ok([ref(7)]) });
    expect((await findWorkItemSuggestions("5", exec)).map((r) => r.id)).toEqual([7]);
  });

  test("one failed call still gives the other's refs", async () => {
    const exec = execOf({
      get_work_item: () => {
        throw new Error("network");
      },
      search_work_items: ok([ref(7)]),
    });
    expect((await findWorkItemSuggestions("5", exec)).map((r) => r.id)).toEqual([7]);
  });

  test("a successful empty search gives an empty list", async () => {
    expect(await findWorkItemSuggestions("nothing", execOf({ search_work_items: ok([]) }))).toEqual([]);
  });

  test("every call failing throws SuggestionsFailed", async () => {
    await expect(findWorkItemSuggestions("login", execOf({ search_work_items: failed }))).rejects.toBeInstanceOf(SuggestionsFailed);
    const throwing = execOf({
      get_work_item: failed,
      search_work_items: () => {
        throw new Error("network");
      },
    });
    await expect(findWorkItemSuggestions("5", throwing)).rejects.toBeInstanceOf(SuggestionsFailed);
  });

  test("a query over 60 characters makes no call", async () => {
    const exec = execOf({});
    expect(await findWorkItemSuggestions("x".repeat(61), exec)).toEqual([]);
    expect(exec).not.toHaveBeenCalled();
  });
});

describe("findPeopleSuggestions", () => {
  test("people come from find_person, at most 8, with only displayName and uniqueName", async () => {
    const candidates = Array.from({ length: 10 }, (_, i) => ({ displayName: `P${i}`, uniqueName: `p${i}@example.com`, id: `id${i}` }));
    const exec = execOf({ find_person: { ok: true, content: JSON.stringify({ candidates }) } });
    const people = await findPeopleSuggestions("p", exec);
    expect(people).toHaveLength(8);
    expect(people[0]).toEqual({ displayName: "P0", uniqueName: "p0@example.com" });
    expect(exec).toHaveBeenCalledWith("find_person", JSON.stringify({ query: "p" }));
  });

  test("find_person failing or an unknown shape throws SuggestionsFailed", async () => {
    await expect(findPeopleSuggestions("p", execOf({ find_person: failed }))).rejects.toBeInstanceOf(SuggestionsFailed);
    const odd = execOf({ find_person: { ok: true, content: '{"candidates":[{"x":1}]}' } });
    await expect(findPeopleSuggestions("p", odd)).rejects.toBeInstanceOf(SuggestionsFailed);
    const thrown = execOf({
      find_person: () => {
        throw new Error("network");
      },
    });
    await expect(findPeopleSuggestions("p", thrown)).rejects.toBeInstanceOf(SuggestionsFailed);
  });

  test("a query over 60 characters makes no call", async () => {
    const exec = execOf({});
    expect(await findPeopleSuggestions("x".repeat(61), exec)).toEqual([]);
    expect(exec).not.toHaveBeenCalled();
  });
});
