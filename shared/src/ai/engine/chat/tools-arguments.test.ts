import { expect, test } from "vitest";
import { executeTool } from "./tools";
import type { ToolExecContext } from "./tool-common";

const ctx = {} as ToolExecContext;

test("blank arguments count as {} (a tool without parameters), not as invalid arguments", async () => {
  for (const blank of ["", "  ", "\n"]) {
    const r = await executeTool("no_such_tool", blank, ctx);
    expect(r.content, JSON.stringify(blank)).toBe("unknown tool");
  }
});

test("arguments that aren't JSON are still invalid", async () => {
  expect((await executeTool("no_such_tool", '{"id":', ctx)).content).toBe("invalid arguments");
});
