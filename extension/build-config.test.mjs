// @vitest-environment node
import { test, expect } from "vitest";
import { esbuildOptions } from "./build-config.mjs";

test("no backend address and no build switches are baked in: the browser is the only way to the AI", () => {
  const define = esbuildOptions("hub").define;
  expect(Object.keys(define)).toEqual(["__REACH_CARDS__"]);
  expect(esbuildOptions("hub").define.__REACH_CARDS__).toBe("true");
  expect(esbuildOptions("settings").define.__REACH_CARDS__).toBe("false");
});
