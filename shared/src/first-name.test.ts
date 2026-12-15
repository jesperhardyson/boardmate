import { test, expect } from "vitest";
import { firstName } from "./first-name";

test.each([
  ["Anna Svensson", "Anna"],
  ["Svensson, Anna", "Anna"],
  ["Svensson, Anna Karin", "Anna"],
  ["  Émile   Zola ", "Émile"],
  ["Anna-Karin Lind", "Anna-Karin"],
])("firstName(%j) gives %j", (input, expected) => {
  expect(firstName(input)).toBe(expected);
});

test.each([[""], ["   "], ["CONTOSO\\jdoe"], ["anna.svensson@contoso.com"], [undefined], [42], ["<script>"]])(
  "firstName(%j) gives undefined (no name to address)",
  (input) => {
    expect(firstName(input)).toBeUndefined();
  },
);

test("firstName rejects unreasonably long names", () => {
  expect(firstName("A".repeat(100))).toBeUndefined();
});
