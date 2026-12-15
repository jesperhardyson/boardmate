import { test, expect } from "vitest";
import {
  isValidCompleteRequest,
  isValidChatRequest,
  sourceKey,
  isValidGenerateChildrenRequest,
  isValidCreateChildrenRequest,
  MAX_FOCUS_LENGTH,
  isValidTestStepsRequest,
  MAX_CHILD_STEPS,
} from "./dto";

const valid = {
  projectId: "p1",
  workItemId: 42,
  feature: "description",
  fieldContent: "text",
};

test("accepts a valid CompleteRequest", () => {
  expect(isValidCompleteRequest(valid)).toBe(true);
});

test("rejects a missing feature", () => {
  const { feature: _feature, ...rest } = valid;
  expect(isValidCompleteRequest(rest)).toBe(false);
});

test("rejects an unknown feature", () => {
  expect(isValidCompleteRequest({ ...valid, feature: "nonsense" })).toBe(false);
});

test("rejects a non-object", () => {
  expect(isValidCompleteRequest(null)).toBe(false);
});

test("accepts writing mode with adhocPrompt", () => {
  expect(
    isValidCompleteRequest({ ...valid, feature: "writing-mode", adhocPrompt: "do X" }),
  ).toBe(true);
});

test("accepts a CompleteRequest with templateId", () => {
  expect(isValidCompleteRequest({ ...valid, templateId: "tmpl-123" })).toBe(true);
});

test("rejects a templateId of the wrong type", () => {
  expect(isValidCompleteRequest({ ...valid, templateId: 123 })).toBe(false);
});

test("accepts a CompleteRequest with target and values", () => {
  expect(
    isValidCompleteRequest({
      ...valid,
      target: "Custom.Risk",
      values: { title: "T", "field:Custom.Risk": "high" },
    }),
  ).toBe(true);
});

test("rejects target or values of the wrong type", () => {
  expect(isValidCompleteRequest({ ...valid, target: 1 })).toBe(false);
  expect(isValidCompleteRequest({ ...valid, values: "x" })).toBe(false);
  expect(isValidCompleteRequest({ ...valid, values: null })).toBe(false);
  expect(isValidCompleteRequest({ ...valid, values: ["a"] })).toBe(false);
  expect(isValidCompleteRequest({ ...valid, values: { title: 1 } })).toBe(false);
});

const validChat = {
  projectId: "p1",
  messages: [{ role: "user", content: "hi" }],
};

test("isValidChatRequest accepts a valid ChatRequest", () => {
  expect(isValidChatRequest(validChat)).toBe(true);
});

test("isValidChatRequest rejects a missing projectId", () => {
  const { projectId: _projectId, ...rest } = validChat;
  expect(isValidChatRequest(rest)).toBe(false);
});

test("isValidChatRequest rejects an invalid role in messages", () => {
  expect(
    isValidChatRequest({ projectId: "p1", messages: [{ role: "system", content: "x" }] }),
  ).toBe(false);
});

test("isValidChatRequest rejects non-array messages", () => {
  expect(isValidChatRequest({ projectId: "p1", messages: "hi" })).toBe(false);
});

test("isValidChatRequest accepts an empty messages array", () => {
  expect(isValidChatRequest({ projectId: "p1", messages: [] })).toBe(true);
});

test("accepts a valid GenerateChildrenRequest", () => {
  expect(isValidGenerateChildrenRequest({
    projectId: "p1", parentId: 1, parentType: "User Story", childType: "Task",
  })).toBe(true);
});

test("GenerateChildrenRequest: focus at most MAX_FOCUS_LENGTH characters", () => {
  const base = { projectId: "p1", parentId: 1, parentType: "User Story", childType: "Task" };
  expect(isValidGenerateChildrenRequest({ ...base, focus: "x".repeat(MAX_FOCUS_LENGTH) })).toBe(true);
  expect(isValidGenerateChildrenRequest({ ...base, focus: "x".repeat(MAX_FOCUS_LENGTH + 1) })).toBe(false);
});

test("rejects a GenerateChildrenRequest without parentType", () => {
  expect(isValidGenerateChildrenRequest({
    projectId: "p1", parentId: 1, childType: "Task",
  })).toBe(false);
});

test("accepts a valid CreateChildrenRequest", () => {
  expect(isValidCreateChildrenRequest({
    projectId: "p1", parentId: 1, parentType: "User Story", childType: "Task",
    items: [{ title: "t", description: "d" }],
  })).toBe(true);
});

test("rejects a CreateChildrenRequest with non-array items", () => {
  expect(isValidCreateChildrenRequest({
    projectId: "p1", parentId: 1, parentType: "User Story", childType: "Task", items: "nope",
  })).toBe(false);
});

test("rejects an item without title or description", () => {
  expect(isValidCreateChildrenRequest({
    projectId: "p1", parentId: 1, parentType: "User Story", childType: "Task",
    items: [{ title: "t" }],
  })).toBe(false);
});

test("isValidChatRequest: interrupted may be missing or a boolean, nothing else", () => {
  const msg = (interrupted: unknown) => ({ projectId: "p1", messages: [{ role: "assistant", content: "x", interrupted }] });
  expect(isValidChatRequest({ projectId: "p1", messages: [{ role: "assistant", content: "x" }] })).toBe(true);
  expect(isValidChatRequest(msg(true))).toBe(true);
  expect(isValidChatRequest(msg(false))).toBe(true);
  expect(isValidChatRequest(msg("yes"))).toBe(false);
  expect(isValidChatRequest(msg(1))).toBe(false);
  expect(isValidChatRequest(msg(null))).toBe(false);
});

test("sourceKey is stable and starts with s", () => {
  const url = "https://dev.azure.com/org/proj/_wiki/wikis/w/1/Page";
  expect(sourceKey(url)).toMatch(/^s[0-9a-f]{8}$/);
  expect(sourceKey(url)).toBe(sourceKey(url));
  expect(sourceKey(url)).not.toBe(sourceKey(`${url}2`));
  expect(sourceKey("")).toMatch(/^s[0-9a-f]{8}$/);
});

test("isValidChatRequest: clientFeatures optional, strings, at most MAX_CLIENT_FEATURES (16)", () => {
  const base = { projectId: "p", messages: [{ role: "user", content: "x" }] };
  expect(isValidChatRequest(base)).toBe(true);
  expect(isValidChatRequest({ ...base, clientFeatures: ["sources", "unknown"] })).toBe(true);
  expect(isValidChatRequest({ ...base, clientFeatures: Array(16).fill("sources") })).toBe(true);
  expect(isValidChatRequest({ ...base, clientFeatures: Array(17).fill("sources") })).toBe(false);
  expect(isValidChatRequest({ ...base, clientFeatures: [1] })).toBe(false);
  expect(isValidChatRequest({ ...base, clientFeatures: "sources" })).toBe(false);
});

test("isValidChatRequest: recentRefs, projectName and unknown fields are not rejected (version skew)", () => {
  expect(
    isValidChatRequest({
      ...validChat,
      recentRefs: [{ id: 4, title: "Sign-in", type: "User Story" }],
      projectName: "Tailspin",
      somethingNew: { x: 1 },
    }),
  ).toBe(true);
  // Junk in the new fields is sanitized by the engine instead of failing validation.
  expect(isValidChatRequest({ ...validChat, recentRefs: "x", projectName: 5 })).toBe(true);
});

// --- Suggestion outcomes ---
test("isValidTestStepsRequest: a project id and a positive whole work item id", () => {
  expect(isValidTestStepsRequest({ projectId: "p1", workItemId: 62 })).toBe(true);
  for (const bad of [null, {}, { projectId: "", workItemId: 1 }, { projectId: "p", workItemId: 0 }, { projectId: "p", workItemId: 1.5 }, { projectId: "p", workItemId: "1" }, { projectId: "x".repeat(200), workItemId: 1 }]) {
    expect(isValidTestStepsRequest(bad)).toBe(false);
  }
});

test("a child suggestion may carry test steps: at most MAX_CHILD_STEPS, a non-empty action, capped texts", () => {
  const req = (steps: unknown) => ({ projectId: "p1", parentId: 1, parentType: "User Story", childType: "Test Case", items: [{ title: "t", description: "d", steps }] });
  expect(isValidCreateChildrenRequest(req([{ action: "Sign in", expected: "" }, { action: "Order", expected: "Shown" }]))).toBe(true);
  expect(isValidCreateChildrenRequest(req(undefined))).toBe(true);
  expect(isValidCreateChildrenRequest(req(Array.from({ length: MAX_CHILD_STEPS + 1 }, () => ({ action: "a", expected: "" }))))).toBe(false);
  expect(isValidCreateChildrenRequest(req([{ action: " ", expected: "" }]))).toBe(false);
  expect(isValidCreateChildrenRequest(req([{ action: "a" }]))).toBe(false);
  expect(isValidCreateChildrenRequest(req([{ action: "x".repeat(1001), expected: "" }]))).toBe(false);
  expect(isValidCreateChildrenRequest(req("steps"))).toBe(false);
});

test("Break down requests need a positive whole parentId (it goes into a WIQL scope check)", () => {
  for (const parentId of [1.5, 1e21, 0, -3, Number.NaN]) {
    expect(isValidGenerateChildrenRequest({ projectId: "p1", parentId, parentType: "User Story", childType: "Task" }), String(parentId)).toBe(false);
    expect(
      isValidCreateChildrenRequest({ projectId: "p1", parentId, parentType: "User Story", childType: "Task", items: [{ title: "t", description: "d" }] }),
      String(parentId),
    ).toBe(false);
  }
});
