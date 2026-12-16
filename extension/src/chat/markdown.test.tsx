import { test, expect, vi, afterEach, beforeAll } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/preact";
import { t } from "../i18n/en-chat-lazy";
import { Markdown, RefText } from "./markdown";

// The code block is a lazy chunk (lazyCard). Warm it up once so the tests
// below render the code blocks synchronously; the lazy behavior itself is tested in lazy.test.tsx.
beforeAll(async () => {
  const { container } = render(<Markdown text={"```\nx\n```"} renderRef={() => null} />);
  await waitFor(() => expect(container.querySelector("pre")).not.toBeNull());
  cleanup();
});

// The tests' renderRef: a recognizable element so we can count refs.
function refLink(id: number, key: string) {
  return (
    <a key={key} data-ref={String(id)} href={`https://ado/${id}`}>
      #{id}
    </a>
  );
}

function md(text: string): Element {
  return render(<Markdown text={text} renderRef={refLink} />).container;
}

function refs(root: Element): string[] {
  return Array.from(root.querySelectorAll("[data-ref]")).map((a) => a.getAttribute("data-ref") ?? "");
}

// --- Basic syntax ---

test("**bold** becomes a strong element", () => {
  const root = md("State: **New**");
  const strong = root.querySelector("strong");
  expect(strong?.textContent).toBe("New");
  expect(root.textContent).toBe("State: New");
});

test("*italic* and _italic_ become em elements", () => {
  const root = md("a *Task* and a _Bug_");
  const ems = Array.from(root.querySelectorAll("em")).map((e) => e.textContent);
  expect(ems).toEqual(["Task", "Bug"]);
});

test("underscores inside words (snake_case_name) don't become italic", () => {
  const root = md("the field my_field_name");
  expect(root.querySelector("em")).toBeNull();
  expect(root.textContent).toBe("the field my_field_name");
});

test("bold can contain italic and a ref", () => {
  const root = md("**see *now* #5**");
  const strong = root.querySelector("strong");
  expect(strong?.querySelector("em")?.textContent).toBe("now");
  expect(refs(strong as Element)).toEqual(["5"]);
});

test("- and * give a bulleted list with one li per line", () => {
  const root = md("Work items:\n- first\n* second **bold**");
  const items = Array.from(root.querySelectorAll("ul > li"));
  expect(items.map((li) => li.textContent)).toEqual(["first", "second bold"]);
  expect(items[1].querySelector("strong")?.textContent).toBe("bold");
  expect(root.querySelector("p")?.textContent).toBe("Work items:");
});

test("1. gives a numbered list", () => {
  const root = md("1. one\n2. two");
  const items = Array.from(root.querySelectorAll("ol > li"));
  expect(items.map((li) => li.textContent)).toEqual(["one", "two"]);
});

test("a numbered list that doesn't start at 1 keeps the start number", () => {
  const root = md("3. three\n4. four");
  expect(root.querySelector("ol")?.getAttribute("start")).toBe("3");
});

test("# to ### become headings with bold text, #### and #12 don't become headings", () => {
  const root = md("# One\n\n## Two\n\n### Three\n\n#### Four");
  const headings = Array.from(root.querySelectorAll(".md-heading strong")).map((h) => h.textContent);
  expect(headings).toEqual(["One", "Two", "Three"]);
  expect(root.textContent).toContain("#### Four");
});

test("a blank line splits paragraphs, a single line break becomes br within the paragraph", () => {
  const root = md("line one\nline two\n\nnew paragraph");
  const ps = root.querySelectorAll("p");
  expect(ps).toHaveLength(2);
  expect(ps[0].querySelectorAll("br")).toHaveLength(1);
  expect(ps[0].textContent).toBe("line oneline two");
  expect(ps[1].textContent).toBe("new paragraph");
});

test("`code` becomes a code element", () => {
  const root = md("run `npm test` now");
  expect(root.querySelector("code")?.textContent).toBe("npm test");
  expect(root.querySelector("pre")).toBeNull();
});

test("a ``` code block becomes pre>code with the content verbatim", () => {
  const root = md("before\n```ts\nconst a = **b**;\n#12 <b>x</b>\n```\nafter");
  const code = root.querySelector("pre > code");
  expect(code?.textContent).toBe("const a = **b**;\n#12 <b>x</b>");
  expect(root.querySelector("pre strong")).toBeNull();
  expect(refs(root)).toEqual([]);
  expect(root.querySelectorAll("p")).toHaveLength(2);
});

test("an unclosed code block runs to the end without crashing", () => {
  const root = md("```\nline 1\nline 2");
  expect(root.querySelector("pre > code")?.textContent).toBe("line 1\nline 2");
});

test("CRLF line endings are handled as regular line breaks", () => {
  const root = md("- a\r\n- b");
  expect(Array.from(root.querySelectorAll("li")).map((li) => li.textContent)).toEqual(["a", "b"]);
});

// --- #id references ---

test("#12 gives a ref via renderRef", () => {
  expect(refs(md("see #12 now"))).toEqual(["12"]);
});

test("#12. and (#12) give a ref", () => {
  expect(refs(md("done: #12."))).toEqual(["12"]);
  expect(refs(md("(see #12)"))).toEqual(["12"]);
});

test("#id at the start of a line and in a list gives a ref", () => {
  expect(refs(md("#7 is done\n- #8 in progress"))).toEqual(["7", "8"]);
});

test("`#12` inside code gives no ref", () => {
  const root = md("run `#12` now");
  expect(refs(root)).toEqual([]);
  expect(root.querySelector("code")?.textContent).toBe("#12");
});

test("abc#12 gives no ref (preceded by a word character)", () => {
  const root = md("abc#12 and é#3 and 5#6");
  expect(refs(root)).toEqual([]);
  expect(root.textContent).toBe("abc#12 and é#3 and 5#6");
});

test("#12abc gives no ref (followed by a word character)", () => {
  expect(refs(md("#12abc"))).toEqual([]);
});

test("unreasonably long IDs become text, not a ref", () => {
  expect(refs(md("#12345678901234567890"))).toEqual([]);
});

test("renderRef gets unique keys", () => {
  const keys: string[] = [];
  render(
    <Markdown
      text={"#1 #1\n\n- #2\n- **#3**"}
      renderRef={(id, key) => {
        keys.push(key);
        return <span key={key}>#{id}</span>;
      }}
    />,
  );
  expect(keys).toHaveLength(4);
  expect(new Set(keys).size).toBe(4);
});

// --- Security: malicious input ---

test("<script> shows as text and creates no script element", () => {
  const root = md("<script>alert(1)</script>");
  expect(root.querySelector("script")).toBeNull();
  expect(root.textContent).toBe("<script>alert(1)</script>");
});

test("<img onerror> shows as text and creates no img element", () => {
  const root = md('<img src=x onerror="alert(1)">');
  expect(root.querySelector("img")).toBeNull();
  expect(root.textContent).toBe('<img src=x onerror="alert(1)">');
});

test("[click](javascript:alert(1)) gives no link — only the text, the target is discarded", () => {
  const root = md("[click](javascript:alert(1)) and [x](https://evil.example)");
  expect(root.querySelector("a")).toBeNull();
  expect(root.textContent).toBe("click and x");
});

test("HTML in bold, code and lists also shows as text", () => {
  const root = md("**<b>x</b>** `<i>y</i>`\n- <iframe src=x>");
  expect(root.querySelector("b, i, iframe")).toBeNull();
  expect(root.textContent).toContain("<iframe src=x>");
});

test("unbalanced **x doesn't crash and shows the text", () => {
  const root = md("**x");
  expect(root.querySelector("strong")).toBeNull();
  expect(root.textContent).toBe("**x");
});

test("unbalanced markers of all kinds show as text", () => {
  const input = "*a _b `c **d ```e";
  const root = md(input);
  expect(root.querySelector("strong, em, code")).toBeNull();
  expect(root.textContent).toBe(input);
});

test("empty text and only blank lines don't crash", () => {
  expect(md("").textContent).toBe("");
  expect(md("\n\n   \n").textContent).toBe("");
});

test("very long and pathological input renders fast (no catastrophic backtracking)", () => {
  const inputs = [
    "*a ".repeat(20000),
    "_a ".repeat(20000),
    "**".repeat(20000) + "x",
    "`".repeat(30000),
    "#".repeat(30000) + "1",
    "x".repeat(100000),
    "- ".repeat(20000),
    "[".repeat(20000) + "](".repeat(20000),
    "**a *b **c *d ".repeat(5000),
  ];
  const start = Date.now();
  for (const input of inputs) {
    const root = md(input);
    expect(root.textContent?.length).toBeGreaterThan(0);
  }
  expect(Date.now() - start).toBeLessThan(3000);
});

test("many lines with lists and paragraphs don't crash", () => {
  const input = Array.from({ length: 3000 }, (_, i) => (i % 3 === 0 ? `- **#${i}**` : `line ${i}`)).join("\n");
  const root = md(input);
  expect(refs(root)).toHaveLength(1000);
});

// --- RefText: the user's messages ---

test("RefText only turns #id into a ref and parses no markdown", () => {
  const { container } = render(<RefText text={"**bold** #4 and abc#5\n- not a list"} renderRef={refLink} />);
  expect(container.querySelector("strong, ul, li")).toBeNull();
  expect(refs(container)).toEqual(["4"]);
  expect(container.textContent).toBe("**bold** #4 and abc#5\n- not a list");
});

test("lines with many spaces and line separators (U+2028) give no quadratic backtracking", () => {
  const start = Date.now();
  const root = md("#" + " ".repeat(50000) + "\u2028x\n-" + " ".repeat(50000) + "\u2028y");
  expect(root.textContent).toContain("x");
  expect(Date.now() - start).toBeLessThan(1000);
});

test("&#106; (HTML entity) gives no ref", () => {
  const root = md("&#106; and &#x6A;");
  expect(refs(root)).toEqual([]);
  expect(root.textContent).toBe("&#106; and &#x6A;");
});

test("the streaming block keeps its DOM node when a new inline element is added", () => {
  const { container, rerender } = render(<Markdown text="a **b**" renderRef={refLink} />);
  const p = container.querySelector("p");
  const strong = container.querySelector("strong");
  rerender(<Markdown text="a **b** and *c* #4" renderRef={refLink} />);
  expect(container.querySelector("p")).toBe(p);
  expect(container.querySelector("strong")).toBe(strong);
  expect(container.querySelector("em")?.textContent).toBe("c");
});

test("the streaming list keeps its DOM node when a new item is added", () => {
  const { container, rerender } = render(<Markdown text={"intro\n- a"} renderRef={refLink} />);
  const ul = container.querySelector("ul");
  const li = container.querySelector("li");
  rerender(<Markdown text={"intro\n- a\n- **b**"} renderRef={refLink} />);
  expect(container.querySelector("ul")).toBe(ul);
  expect(container.querySelector("li")).toBe(li);
  expect(container.querySelectorAll("li")).toHaveLength(2);
});

// --- Links to iterations and areas ---

import { buildPathIndex } from "./markdown";
import type { PathRef } from "@boardmate/shared";

function pathLink(p: PathRef, key: string) {
  return (
    <a key={key} data-path={`${p.kind}:${p.path}`}>
      {p.path}
    </a>
  );
}

const KNOWN: PathRef[] = [
  { kind: "iteration", path: "Tailspin\\Iteration 1" },
  { kind: "iteration", path: "Tailspin\\Iteration 1\\Part A" },
  { kind: "area", path: "Tailspin\\Web" },
];

function mdp(text: string, known: PathRef[] = KNOWN): Element {
  return render(
    <Markdown text={text} renderRef={refLink} paths={buildPathIndex(known)} renderPath={pathLink} />,
  ).container;
}

function linked(root: Element): string[] {
  return Array.from(root.querySelectorAll("[data-path]")).map((a) => a.getAttribute("data-path") ?? "");
}

test("a known path in the assistant's text becomes a link, even followed by punctuation", () => {
  const root = mdp("There are no remaining work items in the current sprint (Tailspin\\Iteration 1).");
  expect(linked(root)).toEqual(["iteration:Tailspin\\Iteration 1"]);
  expect(root.textContent).toBe("There are no remaining work items in the current sprint (Tailspin\\Iteration 1).");
  expect(linked(mdp("See Tailspin\\Web, and Tailspin\\Iteration 1."))).toEqual([
    "area:Tailspin\\Web",
    "iteration:Tailspin\\Iteration 1",
  ]);
});

test("an unknown path becomes no link — model text can never create one", () => {
  expect(linked(mdp("The sprint Tailspin\\Iteration 2 and Other\\Web"))).toEqual([]);
});

test("a partial match becomes no link: a word character or \\ before/after", () => {
  expect(linked(mdp("Tailspin\\Iteration 10"))).toEqual([]);
  expect(linked(mdp("XTailspin\\Web"))).toEqual([]);
  expect(linked(mdp("Tailspin\\Web\\Unknown"))).toEqual([]);
  expect(linked(mdp("Root\\Tailspin\\Web"))).toEqual([]);
  expect(linked(mdp("Tailspin\\Web_2"))).toEqual([]);
});

test("the longest known path wins", () => {
  expect(linked(mdp("In Tailspin\\Iteration 1\\Part A there are two."))).toEqual(["iteration:Tailspin\\Iteration 1\\Part A"]);
});

test("never in code spans or code blocks", () => {
  expect(linked(mdp("`Tailspin\\Web`"))).toEqual([]);
  expect(linked(mdp("```\nTailspin\\Web\n```"))).toEqual([]);
});

test("a path in bold, a list and a heading becomes a link", () => {
  expect(linked(mdp("**Tailspin\\Web**\n\n- Tailspin\\Iteration 1\n\n## Tailspin\\Web"))).toHaveLength(3);
});

test("without paths/renderPath the path is plain text", () => {
  const root = md("Tailspin\\Web");
  expect(root.querySelector("a")).toBeNull();
  expect(root.textContent).toBe("Tailspin\\Web");
});

test("#id and a path on the same line both work", () => {
  const root = mdp("#5 is in Tailspin\\Web");
  expect(refs(root)).toEqual(["5"]);
  expect(linked(root)).toEqual(["area:Tailspin\\Web"]);
});

test("RefText (the user's text) also links known paths and #id", () => {
  const root = render(
    <RefText
      text={"What's in Tailspin\\Web? And #7, not Tailspin\\Website"}
      renderRef={refLink}
      paths={buildPathIndex(KNOWN)}
      renderPath={pathLink}
    />,
  ).container;
  expect(linked(root)).toEqual(["area:Tailspin\\Web"]);
  expect(refs(root)).toEqual(["7"]);
  expect(root.textContent).toBe("What's in Tailspin\\Web? And #7, not Tailspin\\Website");
});

test("many known paths and long text render fast (linear in practice)", () => {
  const many: PathRef[] = Array.from({ length: 200 }, (_, i) => ({ kind: "area", path: `P\\Area ${i}` }));
  const text = "P\\Area 1 ".repeat(2000) + "P ".repeat(20000);
  const start = performance.now();
  const root = mdp(text, many);
  expect(performance.now() - start).toBeLessThan(2000);
  expect(linked(root)).toHaveLength(2000);
});

test("the project root (a path without \\) is never linked, but sub-paths are", () => {
  const known: PathRef[] = [...KNOWN, { kind: "area", path: "Tailspin" }, { kind: "iteration", path: "Tailspin" }];
  const root = mdp("The project Tailspin has Tailspin\\Iteration 1.", known);
  expect(linked(root)).toEqual(["iteration:Tailspin\\Iteration 1"]);
  expect(root.textContent).toBe("The project Tailspin has Tailspin\\Iteration 1.");
});

// --- Markdown links: [text](target) shows as only text ---

test("[#2](#2) becomes a single chip for #2, without a visible target", () => {
  const root = md("See [#2](#2).");
  expect(refs(root)).toEqual(["2"]);
  expect(root.textContent).toBe("See #2.");
});

test("[link](javascript:x) shows only 'link' — no link, no target in the DOM", () => {
  const root = md("[link](javascript:x)");
  expect(root.querySelector("a")).toBeNull();
  expect(root.textContent).toBe("link");
  expect(root.innerHTML).not.toContain("javascript");
});

test("nested brackets in the link text are kept as text", () => {
  const root = md("[a [b] c](https://x.example) end");
  expect(root.querySelector("a")).toBeNull();
  expect(root.textContent).toBe("a [b] c end");
});

test("a link in the link text also becomes only text (the targets are discarded)", () => {
  const root = md("[x [#3](y) z](w)");
  expect(refs(root)).toEqual(["3"]);
  expect(root.textContent).toBe("x #3 z");
});

test("link text can contain bold and #id; links work in bold, lists and headings", () => {
  const root = md("[**bold** #5](u)\n- [#6](#6) — assigned to Anna\n# [Heading](r)\n**[#7](x)**");
  expect(root.querySelector("strong")?.textContent).toBe("bold");
  expect(refs(root)).toEqual(["5", "6", "7"]);
  expect(root.querySelector("li")?.textContent).toBe("#6 — assigned to Anna");
  expect(root.textContent).not.toMatch(/[()]|\]/);
});

test("incomplete link syntax shows as text", () => {
  for (const input of ["[a]", "[a] (b)", "[a](b", "a](b)", "[a(b)", "](x)[", "[]()"]) {
    const root = md(input);
    expect(root.querySelector("a")).toBeNull();
    // "[]()" is an empty link → empty text; the others aren't links.
    expect(root.textContent).toBe(input === "[]()" ? "" : input);
  }
});

test("a link in a code span isn't parsed", () => {
  const root = md("`[x](y)`");
  expect(root.querySelector("code")?.textContent).toBe("[x](y)");
});

test("RefText (the user's text) doesn't parse markdown links", () => {
  const { container } = render(<RefText text="[x](y) #4" renderRef={refLink} />);
  expect(container.textContent).toBe("[x](y) #4");
});

test("pathological links render fast (linear)", () => {
  const inputs = [
    "[".repeat(20000) + "a" + "](b)".repeat(20000),
    "[a](".repeat(20000),
    "[a](b)".repeat(20000),
    "(".repeat(20000) + "[x]" + ")".repeat(20000),
    "[".repeat(20000) + "](" + ")".repeat(20000),
  ];
  const start = Date.now();
  for (const input of inputs) expect(md(input).textContent?.length).toBeGreaterThan(0);
  expect(Date.now() - start).toBeLessThan(3000);
});

test("links nested deeper than the cap also show only the text — no targets", () => {
  const root = md("[a [b [c [#4](d)](e)](f)](g) end");
  expect(root.textContent).toBe("a b c #4 end");
  expect(root.textContent).not.toMatch(/[[\]()]/);
  // #id at the deepest level still becomes a chip.
  expect(refs(root)).toEqual(["4"]);
});

test("deeply nested pathological links render fast and without targets", () => {
  const input = "[".repeat(20000) + "a" + "](b)".repeat(20000);
  const start = Date.now();
  expect(md(input).textContent).toBe("a");
  expect(Date.now() - start).toBeLessThan(3000);
});

// --- Code blocks: label, coloring, copy, collapsing ---

afterEach(() => {
  vi.useRealTimers();
});

const XSS = '<script>alert(1)</script>\n<img src=x onerror="alert(1)">';

function user(text: string): Element {
  return render(<RefText text={text} renderRef={refLink} />).container;
}

test("the language label shows the sanitized info string", () => {
  expect(md("```ts\nx\n```").querySelector(".code-lang")?.textContent).toBe("ts");
  expect(md("```C#  {.x}\nx\n```").querySelector(".code-lang")?.textContent).toBe("c#");
  expect(md("```objective-c++\nx\n```").querySelector(".code-lang")?.textContent).toBe("objective-c++");
});

test("an empty or invalid info string gives no label", () => {
  for (const info of ["", "   ", "<img>", "a".repeat(21), "ts;rm", "été"]) {
    expect(md("```" + info + "\nx\n```").querySelector(".code-lang"), info).toBeNull();
  }
});

test("code blocks are colored with tok spans that only have text as children", () => {
  const root = md("```ts\nconst a = 1; // k\n```");
  expect(root.querySelector(".tok-keyword")?.textContent).toBe("const");
  expect(root.querySelector(".tok-number")?.textContent).toBe("1");
  expect(root.querySelector(".tok-comment")?.textContent).toBe("// k");
  for (const span of Array.from(root.querySelectorAll("pre span"))) expect(span.children).toHaveLength(0);
  expect(root.querySelector("pre > code")?.textContent).toBe("const a = 1; // k");
});

test("an unknown language gives uncolored code", () => {
  const root = md("```brainfuck\nconst a = 1\n```");
  expect(root.querySelector("pre [class^='tok-']")).toBeNull();
  expect(root.querySelector("pre > code")?.textContent).toBe("const a = 1");
});

test("HTML and scripts in the assistant's code blocks show as text, even colored", () => {
  for (const info of ["", "html", "ts", "js"]) {
    const root = md("```" + info + "\n" + XSS + "\n```");
    expect(root.querySelector("script, img, [onerror]"), info).toBeNull();
    expect(root.querySelector("pre > code")?.textContent, info).toBe(XSS);
  }
});

test("HTML and scripts in the user's code blocks and inline code show as text", () => {
  const root = user("look:\n```ts\n" + XSS + "\n```\nand `<img src=x onerror=alert(1)>`");
  expect(root.querySelector("script, img, [onerror]")).toBeNull();
  expect(root.querySelector("pre > code")?.textContent).toBe(XSS);
  expect(root.querySelector("p code, :scope > code")?.textContent).toBe("<img src=x onerror=alert(1)>");
});

test("copy code: the button copies the raw code and shows Copied for about 1.5 s", async () => {
  vi.useFakeTimers();
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const root = md("```ts\nconst a = 1;\n```");
  const btn = root.querySelector(`button[aria-label="${t("chat.copyCode")}"]`) as HTMLButtonElement;
  expect(btn).not.toBeNull();
  await act(async () => {
    fireEvent.click(btn);
  });
  expect(writeText).toHaveBeenCalledWith("const a = 1;");
  expect(root.querySelector("[role=status]")?.textContent).toBe(t("chat.copied"));
  await act(async () => {
    vi.advanceTimersByTime(1500);
  });
  expect(root.querySelector("[role=status]")).toBeNull();
});

test("copy code: fallback via execCommand and an error message when that fails too", async () => {
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  const execCommand = vi.fn(() => false);
  Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
  const root = md("```\nx\n```");
  fireEvent.click(root.querySelector(`button[aria-label="${t("chat.copyCode")}"]`)!);
  expect(execCommand).toHaveBeenCalledWith("copy");
  expect(root.querySelector("[role=status]")?.textContent).toBe(t("chat.copyFailed"));
});

test("copy code: the timer is cleared when the block unmounts", () => {
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  Object.defineProperty(document, "execCommand", { value: vi.fn(() => true), configurable: true });
  const setSpy = vi.spyOn(globalThis, "setTimeout");
  const clearSpy = vi.spyOn(globalThis, "clearTimeout");
  const { container, unmount } = render(<Markdown text={"```\nx\n```"} renderRef={refLink} />);
  fireEvent.click(container.querySelector(`button[aria-label="${t("chat.copyCode")}"]`)!);
  // The feedback timer (1.5 s) — Preact schedules its own timers for effects.
  const idx = setSpy.mock.calls.findIndex((c) => c[1] === 1500);
  expect(idx).toBeGreaterThanOrEqual(0);
  const id = setSpy.mock.results[idx]!.value;
  expect(clearSpy).not.toHaveBeenCalledWith(id);
  unmount();
  expect(clearSpy).toHaveBeenCalledWith(id);
  setSpy.mockRestore();
  clearSpy.mockRestore();
});

test("copy code is hidden while the block streams (unclosed fence), shown when the answer is done", () => {
  const sel = `button[aria-label="${t("chat.copyCode")}"]`;
  expect(md("```ts\nconst a").querySelector(sel)).toBeNull();
  const done = render(<Markdown text={"```ts\nconst a"} renderRef={refLink} complete />).container;
  expect(done.querySelector(sel)).not.toBeNull();
});

test("the copy button and label are also in the user's code blocks", () => {
  const root = user("```sql\nselect 1\n```");
  expect(root.querySelector(".code-lang")?.textContent).toBe("sql");
  expect(root.querySelector(`button[aria-label="${t("chat.copyCode")}"]`)).not.toBeNull();
});

test("blocks over 25 lines collapse with Show all; copy always takes all lines", () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
  const root = md("```\n" + lines.join("\n") + "\n```");
  const code = () => root.querySelector("pre > code")?.textContent ?? "";
  expect(code()).toBe(lines.slice(0, 25).join("\n"));
  const toggle = root.querySelector(".code-more") as HTMLButtonElement;
  expect(toggle.textContent).toBe(t("chat.codeShowAll").replace("{n}", "30"));
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(root.querySelector(`button[aria-label="${t("chat.copyCode")}"]`)!);
  expect(writeText).toHaveBeenCalledWith(lines.join("\n"));
  fireEvent.click(toggle);
  expect(code()).toBe(lines.join("\n"));
  expect(root.querySelector(".code-more")?.getAttribute("aria-expanded")).toBe("true");
});

test("a collapsed block breaks the coloring in the middle of a multiline comment without losing text", () => {
  const lines = ["/*", ...Array.from({ length: 30 }, (_, i) => `k ${i}`), "*/"];
  const root = md("```ts\n" + lines.join("\n") + "\n```");
  expect(root.querySelector("pre > code")?.textContent).toBe(lines.slice(0, 25).join("\n"));
  expect(root.querySelector(".tok-comment")).not.toBeNull();
});

test("exactly 25 lines don't collapse", () => {
  const root = md("```\n" + Array.from({ length: 25 }, () => "x").join("\n") + "\n```");
  expect(root.querySelector(".code-more")).toBeNull();
});

test("pathological code blocks: a very long line, a huge unterminated string, 20k+ characters", () => {
  const inputs = [
    "```ts\n" + "a".repeat(100_000) + "\n```",
    '```ts\nconst s = "' + "x\\".repeat(9_000),
    "```ts\n" + "const a = 1;\n".repeat(2_000) + "```",
    '`' + "x".repeat(50_000),
  ];
  const start = Date.now();
  for (const input of inputs) {
    const root = md(input);
    expect(root.textContent!.length).toBeGreaterThan(100);
    expect(root.querySelector("script, img")).toBeNull();
  }
  for (const input of inputs) expect(user(input).textContent!.length).toBeGreaterThan(100);
  expect(Date.now() - start).toBeLessThan(3000);
});

// --- RefText: code in the user's messages ---

test("RefText parses code blocks and inline code but no other markdown", () => {
  const root = user("**bold** `npm test` #4\n- list\n```\n#5 **x**\n```\n[a](b) after");
  expect(root.querySelector("strong, ul, li, em")).toBeNull();
  expect(root.querySelector(":scope > code")?.textContent).toBe("npm test");
  expect(root.querySelector("pre > code")?.textContent).toBe("#5 **x**");
  expect(refs(root)).toEqual(["4"]);
  expect(root.textContent).toContain("**bold** ");
  expect(root.textContent).toContain("- list");
  expect(root.textContent).toContain("[a](b) after");
});

test("RefText without code is unchanged text", () => {
  const root = user("hi\nthere `not closed");
  expect(root.querySelector("code, pre")).toBeNull();
  expect(root.textContent).toBe("hi\nthere `not closed");
});

// --- Source keys: [source:<key>] ---

/** The tests' renderSource: a known key → a recognizable element, otherwise null. */
function srcRender(known: string[]) {
  return (key: string, nodeKey: string) =>
    known.includes(key) ? (
      <a key={nodeKey} data-src={key} href={`https://learn.microsoft.com/${key}`}>
        source
      </a>
    ) : null;
}

function mdSrc(text: string, known: string[] = ["s00000001"]): Element {
  return render(<Markdown text={text} renderRef={refLink} renderSource={srcRender(known)} />).container;
}

const srcs = (root: Element) => Array.from(root.querySelectorAll("[data-src]")).map((a) => a.getAttribute("data-src"));

test("a known source key becomes a link, an unknown one is hidden instead of shown raw", () => {
  const root = mdSrc("Claim [source:s00000001]. Other [source:s99999999].");
  expect(srcs(root)).toEqual(["s00000001"]);
  expect(root.textContent).toBe("Claim source. Other .");
});

test("the marker is parsed case-insensitively and with one space after the colon; the key in lowercase", () => {
  const root = mdSrc("A [Source:s00000001] B [SOURCE: S00000001] C [source:  s00000001]");
  expect(srcs(root)).toEqual(["s00000001", "s00000001"]);
  // Two spaces isn't a marker: the text stays.
  expect(root.textContent).toBe("A source B source C [source:  s00000001]");
});

test("\"Tip: …\" becomes a tip box and \"> …\" a blockquote (with inline markdown and a source chip)", () => {
  const root = mdSrc("Answer.\n\nTip: do **it like this**.\n\n> This project should be done in 2027\n> and is a React web app. [source:s00000001]\nAfter the quote.");
  const tip = root.querySelector("p.md-tip")!;
  expect(tip.textContent).toBe("Tip: do it like this.");
  expect(tip.querySelector("strong")?.textContent).toBe("it like this");
  const quote = root.querySelector("blockquote")!;
  expect(quote.textContent).toBe("This project should be done in 2027and is a React web app. source");
  expect(quote.querySelectorAll("br")).toHaveLength(1);
  expect(srcs(quote)).toEqual(["s00000001"]);
  // The line after the quote is its own paragraph, and ordinary paragraphs have no class.
  expect(root.querySelectorAll("p")[0]!.className).toBe("");
  expect(Array.from(root.querySelectorAll("p")).at(-1)?.textContent).toBe("After the quote.");
  expect(root.querySelector("blockquote + p")?.textContent).toBe("After the quote.");
  // "Tips:" also counts as a tip box.
  expect(mdSrc("Tips: x").querySelector("p.md-tip")).not.toBeNull();
});

test("a source key in bold, italic and a list becomes a chip, but never in code", () => {
  const root = mdSrc("**bold [source:s00000001]**\n- *item [source:s00000001]*\n\n`[source:s00000001]`\n```\n[source:s00000001]\n```");
  expect(srcs(root)).toEqual(["s00000001", "s00000001"]);
  expect(root.querySelector(":scope code")?.textContent).toBe("[source:s00000001]");
});

test("without renderSource [source:<key>] is text", () => {
  const root = md("A [source:s00000001]");
  expect(root.querySelector("a")).toBeNull();
  expect(root.textContent).toBe("A [source:s00000001]");
});

test("[text](target) is still only text next to a source key", () => {
  const root = mdSrc("[see here](https://evil.example) [source:s00000001] [source:](x) [source:s 1]");
  expect(srcs(root)).toEqual(["s00000001"]);
  expect(root.querySelectorAll("a")).toHaveLength(1);
  expect(root.textContent).toBe("see here source source: [source:s 1]");
});

test("a source key with a link target [source:k](url) becomes a chip and the target is discarded", () => {
  const root = mdSrc("A [source:s00000001](https://evil.example) B");
  expect(srcs(root)).toEqual(["s00000001"]);
  expect(root.textContent).toBe("A source B");
});

test("RefText (the user's text) never makes source chips", () => {
  const root = render(<RefText text="[source:s00000001]" renderRef={refLink} renderSource={srcRender(["s00000001"])} />).container;
  expect(root.querySelector("a")).toBeNull();
});

test("pathological input with many unclosed [source: is linear", () => {
  const root = mdSrc("[source:".repeat(20000));
  expect(srcs(root)).toEqual([]);
});

// --- Work item cards: [item:<id>] ---

type RenderItem = (id: number, block: boolean, key: string) => ReturnType<typeof refLink> | null;

function mdItem(
  text: string,
  renderItem = vi.fn<RenderItem>((id, block, key) => <span key={key} data-item={`${id}:${block ? "block" : "inline"}`} />),
) {
  const root = render(<Markdown text={text} renderRef={refLink} renderItem={renderItem} />).container;
  return { root, renderItem };
}

test("a line with only [item:12] → renderItem(12, true), no <p> around it", () => {
  const { root } = mdItem("Intro\n\n  [item:12]  \nMissing AC.");
  const card = root.querySelector('[data-item="12:block"]')!;
  expect(card).not.toBeNull();
  expect(card.parentElement?.tagName).not.toBe("P");
  expect(root.textContent).toContain("Missing AC.");
});

test("[item:12] in the middle of a sentence → renderItem(12, false)", () => {
  const { root } = mdItem("See [item:12] too.");
  expect(root.querySelector('[data-item="12:inline"]')).not.toBeNull();
  expect(root.textContent).toBe("See  too.");
});

test("renderItem returning null → the text #12 via renderRef (never a raw marker)", () => {
  const { root } = mdItem("[item:12]\nSee [item:13].", vi.fn<RenderItem>(() => null));
  expect(refs(root)).toEqual(["12", "13"]);
  expect(root.textContent).not.toContain("[item:");
});

test("without renderItem (the user's text) the marker isn't parsed", () => {
  const root = md("[item:12]");
  expect(root.textContent).toBe("[item:12]");
  expect(refs(root)).toEqual([]);
});

test("[item:abc], [item:] and 20 digits become text", () => {
  const { root, renderItem } = mdItem(`[item:abc] [item:] [item:${"1".repeat(20)}]`);
  expect(renderItem).not.toHaveBeenCalled();
  expect(root.textContent).toContain("[item:abc]");
});

test("the scan is linear: 10,000 '[item:' without a close finish fast", () => {
  const start = Date.now();
  mdItem("[item:".repeat(10_000));
  expect(Date.now() - start).toBeLessThan(1000);
});

// --- Code cards: [card:<key>] ---

function mdCard(text: string, renderCard = vi.fn((key: string, rowKey: string): ReturnType<typeof refLink> | null => <span key={rowKey} data-card={key} />)) {
  const root = render(<Markdown text={text} renderRef={refLink} renderCard={renderCard} />).container;
  return { root, renderCard };
}

test("markdown: a line with only [card:k1a2b3c] → renderCard; mid-sentence or in the user's text → not parsed", () => {
  const { root } = mdCard("Intro\n\n  [card:k1a2b3c]  \nThree are waiting.");
  const card = root.querySelector('[data-card="k1a2b3c"]')!;
  expect(card).not.toBeNull();
  expect(card.parentElement?.tagName).not.toBe("P");
  expect(root.textContent).toContain("Three are waiting.");
  // In the middle of a sentence: the marker isn't shown (the card ends up after the answer), no card here.
  const inline = mdCard("See [card:k1a2b3c] here.");
  expect(inline.root.querySelector("[data-card]")).toBeNull();
  expect(inline.root.textContent).toBe("See  here.");
  // The user's text (without renderCard): unchanged.
  expect(md("[card:k1a2b3c]").textContent).toBe("[card:k1a2b3c]");
});

test("markdown: an unknown marker isn't shown (renderCard returns null → nothing, no raw marker)", () => {
  const { root } = mdCard("A\n[card:kzzzzzz]\nB", vi.fn(() => null));
  expect(root.textContent).not.toContain("[card:");
  expect(root.textContent).toContain("A");
  // A wrong shape is plain text.
  expect(mdCard("[card:k1]").root.textContent).toBe("[card:k1]");
});

// --- Lists of work item references: [#id, #id …] → renderRefList (the list card) ---

function mdList(text: string, complete = true) {
  const renderRefList = vi.fn((entries: { id: number; rest: string }[], _fallback: unknown, key: string) => (
    <div key={key} data-list={entries.map((e) => e.id).join(",")} />
  ));
  const root = render(<Markdown text={text} renderRef={refLink} renderRefList={renderRefList} complete={complete} />).container;
  return { root, renderRefList };
}

test("markdown: a list (2+ items) where every item is only a #id (optionally with a note) → renderRefList; the text around stays", () => {
  const { root, renderRefList } = mdList("Here is the backlog:\n\n- #54\n- **#55** — waiting on design\n- #56: New\n\nThree items.");
  expect(renderRefList).toHaveBeenCalledTimes(1);
  const [entries, fallback] = renderRefList.mock.calls[0];
  expect(entries).toEqual([
    { id: 54, rest: "" },
    { id: 55, rest: "— waiting on design" },
    { id: 56, rest: ": New" },
  ]);
  // The bullets as the fallback (an unknown work item, the card's chunk loading).
  const ul = render(<>{fallback}</>).container.querySelector("ul");
  expect(ul?.querySelectorAll("li")).toHaveLength(3);
  expect(root.querySelector("[data-list]")?.getAttribute("data-list")).toBe("54,55,56");
  expect(root.querySelector("ul")).toBeNull();
  expect(root.textContent).toContain("Here is the backlog:");
  expect(root.textContent).toContain("Three items.");
  // Numbered lists too.
  expect(mdList("1. #1\n2. #2").renderRefList).toHaveBeenCalledTimes(1);
});

test("markdown: lists with one item, prose before the #id, a continuation line or text glued to the id stay bullets", () => {
  for (const text of ["- #54", "- #54\n- See #55", "- #54\n  more\n- #55", "- #54x\n- #55", "- #54\n- #55\n- text"]) {
    const { root, renderRefList } = mdList(text);
    expect(renderRefList, text).not.toHaveBeenCalled();
    expect(root.querySelector("ul"), text).not.toBeNull();
  }
  // Without renderRefList (the user's text, other surfaces): bullets.
  expect(md("- #54\n- #55").querySelectorAll("li")).toHaveLength(2);
});

test("markdown: while streaming, a list at the end stays bullets (the last #id may be half written); a list followed by text converts", () => {
  expect(mdList("- #54\n- #5", false).renderRefList).not.toHaveBeenCalled();
  expect(mdList("- #54\n- #55\n", false).renderRefList).not.toHaveBeenCalled();
  expect(mdList("- #54\n- #55\n\nMore", false).renderRefList).toHaveBeenCalledTimes(1);
});

test("a code block's scrollable pre can take keyboard focus (wide code scrolls with the arrow keys)", () => {
  const { container } = render(<Markdown text={"```\nconst x = 1;\n```"} renderRef={() => null} complete />);
  expect(container.querySelector("pre")!.getAttribute("tabindex")).toBe("0");
});
