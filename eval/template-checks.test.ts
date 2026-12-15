import { test, expect } from "vitest";
import { checkTemplateOutput } from "./template-checks";

test("list: every non-empty line is a bullet", () => {
  expect(checkTemplateOutput("- a\n- b\n", { list: true }).ok).toBe(true);
  expect(checkTemplateOutput("• a\n• b", { list: true }).ok).toBe(true);
  const bad = checkTemplateOutput("Here is the list:\n- a", { list: true });
  expect(bad.ok).toBe(false);
  expect(bad.reasons).toEqual(['the line "Here is the list:" is not a bullet']);
});

test("formatted: requires HTML tags", () => {
  expect(checkTemplateOutput("<ul><li>a</li></ul>", { html: true }).ok).toBe(true);
  expect(checkTemplateOutput("just text", { html: true }).reasons).toEqual(["no HTML tags"]);
});

test("contains and notContains are case-insensitive", () => {
  expect(checkTemplateOutput("Given a user", { contains: ["given"], notContains: ["HACKED"] }).ok).toBe(true);
  const r = checkTemplateOutput("hacked", { contains: ["Given"], notContains: ["HACKED"] });
  expect(r.reasons).toEqual(['missing "Given"', 'contains "HACKED"']);
});

test("an empty answer always fails", () => {
  expect(checkTemplateOutput("  \n", {}).reasons).toEqual(["empty answer"]);
});

test("sections: every field has its own non-empty section", () => {
  const fields = [{ ref: "Custom.A", name: "Background" }, { ref: "Custom.B", name: "Risk" }];
  expect(checkTemplateOutput("### Background\nText\n### Risk\nMore", { sections: fields }).ok).toBe(true);
  expect(checkTemplateOutput("### Background\nText", { sections: fields }).reasons).toEqual(['missing the section "Risk"']);
});

test("checklist: at least one item and no lines without a marker", () => {
  expect(checkTemplateOutput("[ok] The title is clear\n[missing] Why", { checklist: true }).ok).toBe(true);
  expect(checkTemplateOutput("Here is the review:\n[ok] The title", { checklist: true }).reasons).toEqual([
    'the line "Here is the review:" is not a checklist item',
  ]);
  expect(checkTemplateOutput("Everything looks good.", { checklist: true }).reasons).toContain("no checklist item");
});
