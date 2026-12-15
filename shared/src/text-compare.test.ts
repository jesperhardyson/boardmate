import { expect, test } from "vitest";
import { compareText } from "./text-compare";

test("compareText sorts in English order regardless of the runtime's default locale", () => {
  // In Swedish "\u00c5" sorts after Z; in English it sorts with A.
  expect(["Zeta", "\u00c5ngstr\u00f6m", "beta", "Alpha"].sort(compareText)).toEqual(["Alpha", "\u00c5ngstr\u00f6m", "beta", "Zeta"]);
});
