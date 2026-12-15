import { test, expect, vi } from "vitest";
import { loadOnce } from "./load-once";

test("loads once and reuses the result", async () => {
  const load = vi.fn(async () => ({ v: 1 }));
  const get = loadOnce(load, "couldn't load");
  expect(await get()).toBe(await get());
  expect(load).toHaveBeenCalledTimes(1);
});

test("a load error becomes our own message, not the browser's", async () => {
  const get = loadOnce(async () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: x.js")), "Couldn't load the editing part");
  await expect(get()).rejects.toThrow("Couldn't load the editing part");
});
