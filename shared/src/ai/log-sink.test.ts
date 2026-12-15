import { afterEach, expect, test, vi } from "vitest";
import { logError, setErrorSink } from "./log-sink";

afterEach(() => setErrorSink(() => undefined));

test("passes the place and the error to the sink", () => {
  const sink = vi.fn();
  setErrorSink(sink);
  const error = new Error("x");
  logError("where", error);
  expect(sink).toHaveBeenCalledWith("where", error);
});

test("a sink that throws never reaches the caller", () => {
  setErrorSink(() => {
    throw new Error("sink failed");
  });
  expect(() => logError("where", new Error("x"))).not.toThrow();
});

test("does nothing before a sink is set", async () => {
  vi.resetModules();
  const fresh = await import("./log-sink");
  expect(() => fresh.logError("where", new Error("x"))).not.toThrow();
});
