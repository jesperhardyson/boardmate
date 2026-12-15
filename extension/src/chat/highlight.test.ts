// @vitest-environment node
import { test, expect } from "vitest";
import { highlight, MAX_HIGHLIGHT_CHARS, type Token } from "./highlight";

/** Tokens as "kind:text" for readable comparisons (plain is left out). */
function marked(tokens: Token[]): string[] {
  return tokens.filter((t) => t.kind !== "plain").map((t) => `${t.kind}:${t.text}`);
}

function joined(tokens: Token[]): string {
  return tokens.map((t) => t.text).join("");
}

test("TS: keyword, string with escape, number and line comment", () => {
  const code = 'const x = "a\\"b" + 42; // done';
  const tokens = highlight(code, "ts");
  expect(marked(tokens)).toEqual(["keyword:const", 'string:"a\\"b"', "number:42", "comment:// done"]);
  expect(joined(tokens)).toBe(code);
});

test("JS: block comment and template string over several lines", () => {
  const code = "/* a\n b */ let s = `x\ny`;";
  expect(marked(highlight(code, "javascript"))).toEqual(["comment:/* a\n b */", "keyword:let", "string:`x\ny`"]);
});

test("alias: tsx, js, typescript give the same coloring as ts", () => {
  for (const lang of ["tsx", "js", "typescript", "TS"]) {
    expect(marked(highlight("return 1", lang)), lang).toEqual(["keyword:return", "number:1"]);
  }
});

test("words that contain keywords or digits aren't colored", () => {
  expect(marked(highlight("constant x1 _if", "ts"))).toEqual([]);
});

test("JSON: strings, numbers and true/false/null", () => {
  expect(marked(highlight('{"a": -1.5, "b": true, "c": null}', "json"))).toEqual([
    'string:"a"',
    "number:1.5",
    'string:"b"',
    "keyword:true",
    'string:"c"',
    "keyword:null",
  ]);
});

test("YAML (yml): #-comment after whitespace, but not inside a word", () => {
  expect(marked(highlight("key: a#b # not\nok: true", "yml"))).toEqual(["comment:# not", "keyword:true"]);
});

test("C# (cs, csharp): keywords and comments", () => {
  for (const lang of ["cs", "csharp"]) {
    expect(marked(highlight("public class A { } // x", lang)), lang).toEqual([
      "keyword:public",
      "keyword:class",
      "comment:// x",
    ]);
  }
});

test("Python (py): def, string and #-comment", () => {
  expect(marked(highlight("def f():\n    return 'x'  # answer", "py"))).toEqual([
    "keyword:def",
    "keyword:return",
    "string:'x'",
    "comment:# answer",
  ]);
});

test("Bash (sh, shell): $# isn't a comment", () => {
  for (const lang of ["sh", "shell", "bash"]) {
    expect(marked(highlight('if [ $# -eq 0 ]; then echo "empty"; fi # end', lang)), lang).toEqual([
      "keyword:if",
      "number:0",
      "keyword:then",
      "keyword:echo",
      'string:"empty"',
      "keyword:fi",
      "comment:# end",
    ]);
  }
});

test("SQL: keywords regardless of case and -- comment", () => {
  expect(marked(highlight("SELECT id FROM t where x = 'a' -- k", "sql"))).toEqual([
    "keyword:SELECT",
    "keyword:FROM",
    "keyword:where",
    "string:'a'",
    "comment:-- k",
  ]);
});

test("PowerShell (ps1, powershell): <# #> block, # line and $true", () => {
  for (const lang of ["ps1", "powershell"]) {
    expect(marked(highlight("<# doc #>\nFunction Get-X { return $true } # k", lang)), lang).toEqual([
      "comment:<# doc #>",
      "keyword:Function",
      "keyword:return",
      "keyword:$true",
      "comment:# k",
    ]);
  }
});

test("unknown or empty language: everything is plain in a single token", () => {
  for (const lang of ["", "brainfuck", "html"]) {
    expect(highlight("const x = 1", lang), lang).toEqual([{ text: "const x = 1", kind: "plain" }]);
  }
});

test("empty code gives no tokens", () => {
  expect(highlight("", "ts")).toEqual([]);
});

test("an unterminated string ends at line end; an unterminated comment runs to the end", () => {
  expect(marked(highlight('let a = "open\nlet b', "ts"))).toEqual([
    "keyword:let",
    'string:"open',
    "keyword:let",
  ]);
  expect(marked(highlight("x /* never closed\nmore", "ts"))).toEqual(["comment:/* never closed\nmore"]);
  expect(marked(highlight("<# open", "ps1"))).toEqual(["comment:<# open"]);
  expect(marked(highlight("`open template", "ts"))).toEqual(["string:`open template"]);
  expect(marked(highlight('"ends with escape\\', "ts"))).toEqual(['string:"ends with escape\\']);
});

test(`code over ${MAX_HIGHLIGHT_CHARS} characters isn't colored (one plain token)`, () => {
  const code = "const a = 1;\n".repeat(Math.ceil((MAX_HIGHLIGHT_CHARS + 1) / 13));
  expect(code.length).toBeGreaterThan(MAX_HIGHLIGHT_CHARS);
  expect(highlight(code, "ts")).toEqual([{ text: code, kind: "plain" }]);
});

test("pathological input: linear time and the text is kept exactly", () => {
  const n = MAX_HIGHLIGHT_CHARS - 1;
  const inputs = [
    '"' + "\\".repeat(n - 1), // unterminated string full of escapes
    "`" + "a".repeat(n - 1), // huge unterminated template string
    "/*".repeat(n / 2), // thousands of block comment openers
    "<#".repeat(n / 2),
    "#".repeat(n),
    "1".repeat(n), // one single long number line
    "a ".repeat(n / 2), // very long line of words
    "'\n".repeat(n / 2), // thousands of unterminated strings
  ];
  for (const lang of ["ts", "py", "sql", "ps1", "sh", "yaml", "json", "cs"]) {
    for (const code of inputs) {
      const start = performance.now();
      const tokens = highlight(code, lang);
      expect(performance.now() - start, lang).toBeLessThan(250);
      expect(joined(tokens), lang).toBe(code);
    }
  }
});

test("never throws and keeps the text for random input", () => {
  const alphabet = ["'", '"', "`", "\\", "/", "*", "#", "<", ">", "-", "\n", " ", "1", ".", "a", "$", "if", "é"];
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  for (let round = 0; round < 300; round++) {
    let code = "";
    for (let i = 0; i < 40; i++) code += alphabet[Math.floor(rand() * alphabet.length)];
    for (const lang of ["ts", "json", "yml", "cs", "py", "sh", "sql", "ps1", "x"]) {
      const tokens = highlight(code, lang);
      expect(joined(tokens)).toBe(code);
      expect(tokens.every((t) => t.text.length > 0)).toBe(true);
    }
  }
});
