import { test, expect } from "vitest";
import { parseSteps, serializeSteps, stepParams, type StepItem } from "./test-steps";

/** The exact Steps value ADO stored for Test Case #62 (verified live 2026-10-28). */
const LIVE =
  '<steps id="0" last="6"><compref id="2" ref="61"></compref><step id="3" type="ActionStep"><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;Go to stores&lt;/p&gt;&lt;/div&gt;</parameterizedString><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;&lt;/p&gt;&lt;/div&gt;</parameterizedString><description /></step><step id="4" type="ValidateStep"><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;Select the store @store&lt;/p&gt;&lt;/div&gt;</parameterizedString><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;The store is marked as chosen.&lt;/p&gt;&lt;/div&gt;</parameterizedString><description /></step></steps>';

test("parseSteps reads the live sample: shared steps, actions and validations", () => {
  const parsed = parseSteps(LIVE)!;
  expect(parsed.last).toBe(6);
  expect(parsed.items.map((i) => (i.kind === "shared" ? ["shared", i.id, i.ref] : [i.id, i.action, i.expected]))).toEqual([
    ["shared", 2, 61],
    [3, "Go to stores", ""],
    [4, "Select the store @store", "The store is marked as chosen."],
  ]);
  expect(parsed.items[0].raw).toBe('<compref id="2" ref="61"></compref>');
});

test("an unchanged round trip of the live sample is byte-identical", () => {
  const parsed = parseSteps(LIVE)!;
  expect(serializeSteps(parsed, parsed.items)).toBe(LIVE);
  // Copies with the same texts (no raw) are also unchanged.
  const copies = parsed.items.map((i) => (i.kind === "step" ? { kind: "step" as const, id: i.id, action: i.action, expected: i.expected } : i));
  expect(serializeSteps(parsed, copies)).toBe(LIVE);
});

test("empty or missing Steps is an empty list", () => {
  for (const v of [undefined, null, "", "  "]) expect(parseSteps(v)).toEqual({ last: 0, items: [] });
  expect(parseSteps('<steps id="0" last="0"/>')).toEqual({ last: 0, items: [] });
  expect(parseSteps('<steps id="0" last="1"></steps>')).toEqual({ last: 1, items: [] });
});

test("changing one step keeps its id, rewrites only that step and leaves the rest verbatim", () => {
  const parsed = parseSteps(LIVE)!;
  const next = parsed.items.map((i) => (i.kind === "step" && i.id === 3 ? { ...i, action: "Open Choose store", expected: "The list opens" } : i));
  const xml = serializeSteps(parsed, next);
  expect(xml).toContain(
    '<step id="3" type="ValidateStep"><parameterizedString isformatted="true">&lt;DIV&gt;&lt;P&gt;Open Choose store&lt;/P&gt;&lt;/DIV&gt;</parameterizedString><parameterizedString isformatted="true">&lt;DIV&gt;&lt;P&gt;The list opens&lt;/P&gt;&lt;/DIV&gt;</parameterizedString><description/></step>',
  );
  expect(xml.startsWith('<steps id="0" last="6"><compref id="2" ref="61"></compref>')).toBe(true);
  expect(xml).toContain((parsed.items[2] as { raw: string }).raw);
  expect(parseSteps(xml)!.items[1]).toMatchObject({ id: 3, action: "Open Choose store", expected: "The list opens" });
});

test("appended steps get ids after last, and last is updated", () => {
  const parsed = parseSteps(LIVE)!;
  const added: StepItem[] = [
    { kind: "step", id: 0, action: "Pick up the order", expected: "" },
    { kind: "step", id: -1, action: "Scan the code", expected: "Shows Picked up" },
  ];
  const xml = serializeSteps(parsed, [...parsed.items, ...added]);
  expect(xml.startsWith('<steps id="0" last="8">')).toBe(true);
  const again = parseSteps(xml)!;
  expect(again.last).toBe(8);
  expect(again.items.slice(3)).toMatchObject([
    { id: 7, action: "Pick up the order", expected: "" },
    { id: 8, action: "Scan the code", expected: "Shows Picked up" },
  ]);
  expect(xml).toContain('<step id="7" type="ActionStep">');
  expect(xml).toContain('<step id="8" type="ValidateStep">');
});

test("steps from scratch start at id 1 with an empty <DIV><P></P></DIV> for no expected result", () => {
  const xml = serializeSteps({ last: 0, items: [] }, [{ kind: "step", id: 0, action: "Sign in", expected: "" }]);
  expect(xml).toBe(
    '<steps id="0" last="1"><step id="1" type="ActionStep"><parameterizedString isformatted="true">&lt;DIV&gt;&lt;P&gt;Sign in&lt;/P&gt;&lt;/DIV&gt;</parameterizedString><parameterizedString isformatted="true">&lt;DIV&gt;&lt;P&gt;&lt;/P&gt;&lt;/DIV&gt;</parameterizedString><description/></step></steps>',
  );
});

test("a shared step reference with nested elements is kept verbatim", () => {
  const compref = '<compref id="2" ref="61"><step id="9" type="ActionStep"><parameterizedString isformatted="true">x</parameterizedString></step><compref id="3" ref="70" /></compref>';
  const xml = `<steps id="0" last="9">${compref}<step id="4" type="ActionStep"><parameterizedString isformatted="true">a</parameterizedString><parameterizedString isformatted="true"></parameterizedString><description /></step></steps>`;
  const parsed = parseSteps(xml)!;
  expect(parsed.items[0]).toEqual({ kind: "shared", id: 2, ref: 61, raw: compref });
  expect(serializeSteps(parsed, parsed.items)).toBe(xml);
  const self = parseSteps('<steps id="0" last="2"><compref id="2" ref="61" /></steps>')!;
  expect(self.items).toEqual([{ kind: "shared", id: 2, ref: 61, raw: '<compref id="2" ref="61" />' }]);
});

test("entities, quotes and markup in texts round-trip as text", () => {
  const text = 'Type <b>"a & b"</b> \'quoted\'';
  const xml = serializeSteps({ last: 0, items: [] }, [{ kind: "step", id: 0, action: text, expected: "1 < 2 & 3 > 2" }]);
  expect(xml).not.toContain("<b>");
  expect(parseSteps(xml)!.items[0]).toMatchObject({ action: text, expected: "1 < 2 & 3 > 2" });
});

test("several lines become several paragraphs and come back as lines", () => {
  const xml = serializeSteps({ last: 0, items: [] }, [{ kind: "step", id: 0, action: "Line one\nLine two", expected: "" }]);
  expect(xml).toContain("&lt;DIV&gt;&lt;P&gt;Line one&lt;/P&gt;&lt;P&gt;Line two&lt;/P&gt;&lt;/DIV&gt;");
  expect(parseSteps(xml)!.items[0]).toMatchObject({ action: "Line one\nLine two" });
});

test("formatted texts become plain text: paragraphs and <br> are lines, tags are dropped", () => {
  const html = "&lt;div&gt;&lt;p&gt;One &lt;b&gt;bold&lt;/b&gt;&lt;/p&gt;&lt;p&gt;Two&lt;br/&gt;Three&amp;amp;&amp;nbsp;four&lt;/p&gt;&lt;/div&gt;";
  const xml = `<steps id="0" last="1"><step id="1" type="ActionStep"><parameterizedString isformatted="true">${html}</parameterizedString><parameterizedString isformatted="true" /><description /></step></steps>`;
  expect(parseSteps(xml)!.items[0]).toMatchObject({ action: "One bold\nTwo\nThree& four", expected: "" });
});

test("unformatted texts are taken as plain text", () => {
  const xml = '<steps id="0" last="1"><step id="1" type="ValidateStep"><parameterizedString isformatted="false">a &lt;b&gt;</parameterizedString><parameterizedString>ok</parameterizedString></step></steps>';
  expect(parseSteps(xml)!.items[0]).toMatchObject({ action: "a <b>", expected: "ok" });
});

test("ActionStep or ValidateStep follows whether there is an expected result", () => {
  const xml = serializeSteps({ last: 0, items: [] }, [
    { kind: "step", id: 0, action: "a", expected: "" },
    { kind: "step", id: 0, action: "b", expected: "  " },
    { kind: "step", id: 0, action: "c", expected: "done" },
  ]);
  expect(xml.match(/type="\w+"/g)).toEqual(['type="ActionStep"', 'type="ActionStep"', 'type="ValidateStep"']);
});

test("unparseable or unknown structures give null", () => {
  const bad = [
    "not xml",
    "<steps>",
    '<steps id="0" last="2"><step id="1" type="ActionStep">',
    '<steps id="0" last="2"><unknown /></steps>',
    '<steps id="0" last="2"><step id="x" type="ActionStep"></step></steps>',
    '<steps id="0" last="2"><step id="1" type="ActionStep"><parameterizedString>a</parameterizedString><parameterizedString>b</parameterizedString><parameterizedString>c</parameterizedString></step></steps>',
    '<steps id="0" last="2"><step id="1" type="ActionStep"><other>a</other></step></steps>',
    '<steps id="0" last="2"><step id="1" type="ActionStep"></step><step id="1" type="ActionStep"></step></steps>',
    '<steps id="0" last="2"><compref id="2"></compref></steps>',
    '<steps id="0" last="2"><compref id="2" ref="61"><compref id="3" ref="7"></compref></steps>',
    '<steps id="0" last="2"></steps>trailing',
    '<other id="0"></other>',
  ];
  for (const xml of bad) expect(parseSteps(xml), xml).toBeNull();
});

test("last is never below the highest id", () => {
  expect(parseSteps('<steps id="0" last="1"><compref id="5" ref="61" /></steps>')!.last).toBe(5);
});

test("serializeSteps refuses a shared step that is not in the base", () => {
  expect(() => serializeSteps({ last: 0, items: [] }, [{ kind: "shared", id: 2, ref: 61, raw: "<compref/>" }])).toThrow();
});

test("stepParams finds @parameters but not e-mail addresses", () => {
  expect(stepParams("Select the store @store and @size_2, then @store again")).toEqual(["@store", "@size_2"]);
  expect(stepParams("Mail anna@example.com")).toEqual([]);
  expect(stepParams("")).toEqual([]);
});

test("characters XML can't carry (control characters, lone surrogates) are removed from new texts", () => {
  const xml = serializeSteps({ last: 0, items: [] }, [{ kind: "step", id: 0, action: "Open\u0000 the\u0008 app\uD800", expected: "Ok\u001F" }]);
  expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF]/);
  expect(parseSteps(xml)!.items[0]).toMatchObject({ action: "Open the app", expected: "Ok" });
});
