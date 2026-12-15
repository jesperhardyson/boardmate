import { test, expect } from "vitest";
import { STANDARD_TEMPLATE_META } from "@boardmate/shared/src/standard-templates";
import { STANDARD_TEMPLATE_IDS } from "./standard-template-ids";

test("the ID list equals the standard templates' catalog", () => {
  expect(STANDARD_TEMPLATE_IDS).toEqual(STANDARD_TEMPLATE_META.map((t) => t.id));
});
