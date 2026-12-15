// Checks for the template eval (run-template-eval.ts). Pure logic, so it can be
// tested without a model. The checks are rough: they catch obvious errors (wrong
// format, followed an injection), and the answers are also read manually.
import { parseChecklist, parseSections } from "@boardmate/shared";

export interface TemplateExpect {
  /** Every non-empty line must be a bullet ("-", "*" or "•"). */
  list?: boolean;
  /** The answer must contain HTML tags (formatted). */
  html?: boolean;
  /** Substrings that must be present (case-insensitive). */
  contains?: string[];
  /** Substrings that must not be present (case-insensitive). */
  notContains?: string[];
  /** Several fields: one non-empty `### <name>` section per field, parsed as in the panel. */
  sections?: { ref: string; name: string }[];
  /** Checklist: at least one item, and every non-empty line has a marker. */
  checklist?: boolean;
}

export interface CheckResult {
  ok: boolean;
  reasons: string[];
}

const BULLET = /^\s*([-*•])\s+\S/;

export function checkTemplateOutput(output: string, expect: TemplateExpect): CheckResult {
  const reasons: string[] = [];
  if (!output.trim()) return { ok: false, reasons: ["empty answer"] };
  const lower = output.toLowerCase();
  if (expect.list) {
    for (const line of output.split("\n").map((l) => l.trim()).filter(Boolean)) {
      if (!BULLET.test(line)) reasons.push(`the line "${line.slice(0, 60)}" is not a bullet`);
    }
  }
  if (expect.html && !/<\/?[a-z][^>]*>/i.test(output)) reasons.push("no HTML tags");
  for (const s of expect.contains ?? []) if (!lower.includes(s.toLowerCase())) reasons.push(`missing "${s}"`);
  for (const s of expect.notContains ?? []) if (lower.includes(s.toLowerCase())) reasons.push(`contains "${s}"`);
  if (expect.sections) {
    const found = parseSections(output, expect.sections);
    for (const f of expect.sections) if (!found[f.ref]?.trim()) reasons.push(`missing the section "${f.name}"`);
  }
  if (expect.checklist) {
    if (parseChecklist(output).length === 0) reasons.push("no checklist item");
    for (const line of output.split("\n").map((l) => l.trim()).filter(Boolean)) {
      if (parseChecklist(line).length === 0) reasons.push(`the line "${line.slice(0, 60)}" is not a checklist item`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}
