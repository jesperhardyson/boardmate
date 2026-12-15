import { test, expect, vi } from "vitest";
import type { CompleteRequest, SseChunk } from "@boardmate/shared";
import { runReviewTemplate } from "./review-runner";

test("runs a custom review template with the engine's values and parses the checklist", async () => {
  let seen: CompleteRequest | undefined;
  const stream = vi.fn(async function* (req: CompleteRequest): AsyncIterable<SseChunk> {
    seen = req;
    yield { type: "delta", text: "[ok] The title is clear\n[missing] No why (run: default-description)\n" };
    yield { type: "done" };
  });
  const items = await runReviewTemplate({ id: "p-review", title: "Custom" }, { projectId: "p", workItemId: 10, type: "Requirement", runnable: ["default-description"] }, stream);
  expect(seen).toEqual({
    projectId: "p",
    workItemId: 10,
    feature: "review",
    fieldContent: "",
    templateId: "p-review",
    values: {},
    readItemValues: true,
    type: "Requirement",
    runnable: ["default-description"],
  });
  expect(items).toEqual([
    { mark: "ok", text: "The title is clear" },
    { mark: "missing", text: "No why", run: "default-description" },
  ]);
});

test("an error in the stream is thrown", async () => {
  const stream = async function* (): AsyncIterable<SseChunk> {
    yield { type: "error", message: "backend responded 500" };
  };
  await expect(runReviewTemplate({ id: "x", title: "X" }, { projectId: "p", workItemId: 1, runnable: [] }, stream)).rejects.toThrow("backend responded 500");
});
