import { test, expect, vi } from "vitest";
import { mentionAt, pickedQuery, replaceMention, referencedIds, referencedPeople } from "./mention";
import { removeReference, matchRefs, mergeOptions } from "./MentionPopup";

const at = (text: string) => mentionAt(text, text.length);

test("a # at line start or after a space opens; the query is the text up to the caret", () => {
  expect(at("#")).toEqual({ start: 0, query: "", trigger: "#" });
  expect(at("Break down #12")).toEqual({ start: 11, query: "12", trigger: "#" });
  expect(at("line one\n#exp")).toEqual({ start: 9, query: "exp", trigger: "#" });
  expect(at("see #export ap")).toEqual({ start: 4, query: "export ap", trigger: "#" });
});

test("inside a word, in code or as a markdown heading opens nothing", () => {
  expect(at("abc#12")).toBeNull();
  expect(at("run `#1")).toBeNull();
  expect(at("`a` and `#1")).toBeNull();
  expect(at("# Heading")).toBeNull();
  expect(at("## Heading")).toBeNull();
});

test("after a picked ID and a space the list closes; a trailing space closes", () => {
  expect(at("#12 ")).toBeNull();
  expect(at("#12 hey")).toBeNull();
  expect(at("#export ")).toBeNull();
});

test("the caret decides: text after the caret doesn't count; a too long query closes", () => {
  expect(mentionAt("#12 and more", 3)).toEqual({ start: 0, query: "12", trigger: "#" });
  expect(at(`#${"a".repeat(41)}`)).toBeNull();
  expect(at(`#${"a".repeat(40)}`)).toEqual({ start: 0, query: "a".repeat(40), trigger: "#" });
});

test("replaceMention replaces #query with #id and a space, and gives the caret's new position", () => {
  expect(replaceMention("Break down #exp thanks", { start: 11, query: "exp", trigger: "#" }, 11 + 4, "#42 ")).toEqual({
    text: "Break down #42 thanks",
    caret: 15,
  });
  expect(replaceMention("#", { start: 0, query: "", trigger: "#" }, 1, "#7 ")).toEqual({ text: "#7 ", caret: 3 });
});

test("referencedIds: known #id in the text, in order and without duplicates; removeReference removes them", () => {
  const known = new Set([1, 2]);
  expect(referencedIds("#2 and #1 and #2 and #9 and a#1", (id) => known.has(id))).toEqual([2, 1]);
  expect(removeReference("Compare #2 and #1 with #2.", 2)).toBe("Compare and #1 with.");
});

const ref = (id: number, title: string) => ({ id, title, type: "T", state: "S" });

test("matchRefs: ID that starts with the query or title that contains it (case-insensitive); empty query gives all", () => {
  const refs = [ref(12, "Export of data"), ref(120, "Import"), ref(7, "EXPORTing report")];
  expect(matchRefs(refs, "12").map((r) => r.id)).toEqual([12, 120]);
  expect(matchRefs(refs, "export").map((r) => r.id)).toEqual([12, 7]);
  expect(matchRefs(refs, "").map((r) => r.id)).toEqual([12, 120, 7]);
});

test("mergeOptions: the conversation's work items first, then the search's without duplicates, at most 8", () => {
  const local = [ref(1, "a"), ref(2, "b")];
  const remote = [ref(2, "b"), ...Array.from({ length: 10 }, (_, i) => ref(10 + i, "r"))];
  const merged = mergeOptions(local, remote);
  expect(merged).toHaveLength(8);
  expect(merged.slice(0, 3).map((r) => r.id)).toEqual([1, 2, 10]);
});

test("@: at line start or after a space, names with spaces and dots; not in email addresses", () => {
  expect(at("Assign to @an")).toEqual({ start: 10, query: "an", trigger: "@" });
  expect(at("@")).toEqual({ start: 0, query: "", trigger: "@" });
  expect(at("@Anna Sv")).toEqual({ start: 0, query: "Anna Sv", trigger: "@" });
  expect(at("@anna.sv")).toEqual({ start: 0, query: "anna.sv", trigger: "@" });
  expect(at("email anna@contoso.com")).toBeNull();
  expect(at("@anna ")).toBeNull();
});

test("@: after a picked name the list closes even when the text continues", () => {
  const picked = pickedQuery(new Map([[0, "Anna Svensson"]]));
  expect(mentionAt("@Anna Svensson and", 18, picked)).toBeNull();
  expect(mentionAt("@Anna Sv", 8, picked)).toEqual({ start: 0, query: "Anna Sv", trigger: "@" });
  // Another @ (other position) with the same start is a new search.
  const short = pickedQuery(new Map([[0, "Anna"]]));
  expect(mentionAt("@Anna hey @Anna S", 17, short)).toEqual({ start: 10, query: "Anna S", trigger: "@" });
  expect(mentionAt("#12 and @an", 11)).toEqual({ start: 8, query: "an", trigger: "@" });
});

test("@: replaceMention writes @name and a space; referencedPeople finds picked names in the text", () => {
  expect(replaceMention("Ping @an", { start: 5, query: "an", trigger: "@" }, 8, "@Anna Svensson ")).toEqual({
    text: "Ping @Anna Svensson ",
    caret: 20,
  });
  const anna = { displayName: "Anna Svensson", uniqueName: "anna@contoso.com" };
  const bo = { displayName: "Bo", uniqueName: "bo@contoso.com" };
  const people = new Map([[anna.displayName, anna], [bo.displayName, bo]]);
  expect(referencedPeople("Ping @Anna Svensson and @me, not Bo", people)).toEqual([anna]);
  expect(referencedPeople("@Bo.", people)).toEqual([bo]);
  expect(referencedPeople("mail@Bo", people)).toEqual([]);
});

test("referencedPeople: the longest name wins — @Anna Svensson doesn't also count as @Anna", () => {
  const anna = { displayName: "Anna", uniqueName: "anna@contoso.com" };
  const annaS = { displayName: "Anna Svensson", uniqueName: "anna.s@contoso.com" };
  const people = new Map([[anna.displayName, anna], [annaS.displayName, annaS]]);
  expect(referencedPeople("Ping @Anna Svensson", people)).toEqual([annaS]);
  expect(referencedPeople("@Anna and @Anna Svensson", people)).toEqual([anna, annaS]);
});

test("matchRefs matches regardless of the browser locale (Turkish: 'I' must not lowercase to dotless 'ı')", () => {
  const lower = String.prototype.toLocaleLowerCase;
  vi.spyOn(String.prototype, "toLocaleLowerCase").mockImplementation(function (this: string, locales?: Intl.LocalesArgument) {
    return lower.call(this, locales ?? "tr");
  });
  try {
    const refs = [{ id: 7, title: "Issue in login" }, { id: 8, title: "Other" }];
    expect(matchRefs(refs, "issue").map((r) => r.id)).toEqual([7]);
    expect(matchRefs(refs, "ISSUE").map((r) => r.id)).toEqual([7]);
  } finally {
    vi.restoreAllMocks();
  }
});
