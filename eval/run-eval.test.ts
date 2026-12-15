import { test, expect } from "vitest";
import { matchesExpectation, scoreRun } from "./eval-match";

test("the same tool without expectArgs matches regardless of arguments", () => {
  expect(
    matchesExpectation({ tool: "get_work_item", args: { id: 22 } }, { expectTool: "get_work_item" }),
  ).toBe(true);
});

test("a wrong tool does not match", () => {
  expect(
    matchesExpectation({ tool: "search_work_items", args: {} }, { expectTool: "get_work_item" }),
  ).toBe(false);
});

test("expectTool null matches only when no tool was called", () => {
  expect(matchesExpectation({ tool: null, args: {} }, { expectTool: null })).toBe(true);
  expect(matchesExpectation({ tool: "list_areas", args: {} }, { expectTool: null })).toBe(false);
});

test("an expected tool but no call does not match", () => {
  expect(matchesExpectation({ tool: null, args: {} }, { expectTool: "list_areas" })).toBe(false);
});

test("expectArgs is matched as a subset", () => {
  expect(
    matchesExpectation(
      { tool: "search_work_items", args: { assignedToMe: true, top: 20, text: "x" } },
      { expectTool: "search_work_items", expectArgs: { assignedToMe: true } },
    ),
  ).toBe(true);
});

test("rejectArgText: an argument that contains a rejected text (e.g. an existing criterion) does not match", () => {
  const expected = {
    expectTool: "propose_field_update",
    expectArgs: { mode: "append" },
    rejectArgText: { newValue: ["The filter must be fast."] },
  };
  const call = (newValue: unknown) => ({ tool: "propose_field_update", args: { mode: "append", newValue } });
  expect(matchesExpectation(call("- Given an error\n- Then a message is shown"), expected)).toBe(true);
  // Case, list markers, punctuation and HTML do not matter.
  expect(matchesExpectation(call("- New line\n- the filter  MUST be fast"), expected)).toBe(false);
  expect(matchesExpectation(call("<ul><li>The filter must be fast</li></ul>"), expected)).toBe(false);
  // A word that only starts the same way does not count.
  expect(matchesExpectation(call("The filter must be faster"), expected)).toBe(true);
  expect(matchesExpectation(call(undefined), expected)).toBe(true);
});

test("a missing or different argument value does not match", () => {
  const expected = { expectTool: "search_work_items", expectArgs: { assignedToMe: true } };
  expect(matchesExpectation({ tool: "search_work_items", args: {} }, expected)).toBe(false);
  expect(
    matchesExpectation({ tool: "search_work_items", args: { assignedToMe: false } }, expected),
  ).toBe(false);
});

test("arrays are compared regardless of order", () => {
  const expected = { expectTool: "search_work_items", expectArgs: { types: ["Bug", "Task"] } };
  expect(
    matchesExpectation({ tool: "search_work_items", args: { types: ["task", "bug"] } }, expected),
  ).toBe(true);
});

test("arrays with different length or content do not match", () => {
  const expected = { expectTool: "search_work_items", expectArgs: { types: ["Bug", "Task"] } };
  expect(
    matchesExpectation({ tool: "search_work_items", args: { types: ["Bug"] } }, expected),
  ).toBe(false);
  expect(
    matchesExpectation({ tool: "search_work_items", args: { types: ["Bug", "Epic"] } }, expected),
  ).toBe(false);
});

test("strings are compared case-insensitively", () => {
  expect(
    matchesExpectation(
      { tool: "search_work_items", args: { states: "ACTIVE" } },
      { expectTool: "search_work_items", expectArgs: { states: "active" } },
    ),
  ).toBe(true);
});

test("numbers and booleans are compared strictly", () => {
  expect(
    matchesExpectation(
      { tool: "get_work_item", args: { id: "22" } },
      { expectTool: "get_work_item", expectArgs: { id: 22 } },
    ),
  ).toBe(false);
});

test("nested objects are matched as a subset", () => {
  expect(
    matchesExpectation(
      { tool: "t", args: { a: { b: "X", c: 1 } } },
      { expectTool: "t", expectArgs: { a: { b: "x" } } },
    ),
  ).toBe(true);
});

test("scoreRun: errors are counted separately and are not part of the accuracy", () => {
  expect(scoreRun(["hit", "miss", "error", "hit", "error"])).toEqual({
    hits: 2,
    misses: 1,
    errors: 2,
    unknownTools: 0,
    scored: 3,
    accuracyPct: (2 / 3) * 100,
  });
});

test("scoreRun: only errors gives 0 scored and no percentage", () => {
  expect(scoreRun(["error"])).toEqual({ hits: 0, misses: 0, errors: 1, unknownTools: 0, scored: 0, accuracyPct: null });
  expect(scoreRun([])).toMatchObject({ scored: 0, accuracyPct: null });
});

test("questions.json: every question has an unambiguous tool and arguments that can be matched", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const qs = JSON.parse(readFileSync(fileURLToPath(new URL("./questions.json", import.meta.url)), "utf8")) as {
    question: string;
    expectTool: string | null;
    expectArgs?: Record<string, unknown>;
  }[];
  const { executeTool } = await import("@boardmate/shared/src/ai/engine/chat/tools");
  for (const q of qs) {
    // Incomplete area paths (without "Project\\") and exact person names cannot be hit exactly by the model.
    if (typeof q.expectArgs?.areaPath === "string") expect(q.expectArgs.areaPath).toContain("\\");
    if (q.question.includes("Ben's")) expect(q.expectArgs?.assignedTo).toBeUndefined();
    if (q.expectTool === "propose_field_update") {
      // Assignment always goes via find_person; only unassigning (empty value) is suggested directly.
      if (q.question.toLowerCase().includes("assign")) {
        expect(q.expectArgs).toMatchObject({ field: "System.AssignedTo", newValue: "" });
      }
      if (typeof q.expectArgs?.field === "string") {
        // The field (and mode) must be one that propose_field_update actually accepts.
        const newValue =
          typeof q.expectArgs.newValue === "string"
            ? q.expectArgs.newValue
            : q.expectArgs.field === "Microsoft.VSTS.Common.Priority"
              ? "1"
              : "x";
        const r = await executeTool(
          "propose_field_update",
          JSON.stringify({ id: 1, field: q.expectArgs.field, newValue, mode: q.expectArgs.mode }),
          // The existence check (project-scoped WIQL) gets a hit; the path fields
          // are checked against a tree that contains the expected path.
          {
            token: "t",
            projectId: "p",
            adoBaseUrl: "http://ado",
            fetchFn: (async (url: string | URL | Request) =>
              new Response(
                JSON.stringify(
                  String(url).includes("/classificationnodes/") ? { path: `\\${newValue}` } : { workItems: [{ id: 1 }] },
                ),
              )) as typeof fetch,
          } as Parameters<typeof executeTool>[2],
        );
        expect(r.ok).toBe(true);
      }
    }
  }
  // Assign someone: the first tool is find_person, not a suggestion.
  expect(qs.find((q) => q.question === "Assign #2 to Anna")?.expectTool).toBe("find_person");
  // Ambiguous: "What's left in the sprint?" can be both a search and a sprint summary.
  expect(qs.map((q) => q.question)).not.toContain("What's left in the sprint?");
});

test("questions.json: a general backlog question expects search_work_items without text", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const qs = JSON.parse(readFileSync(fileURLToPath(new URL("./questions.json", import.meta.url)), "utf8")) as {
    question: string;
    expectTool: string | null;
    expectArgs?: Record<string, unknown>;
  }[];
  const q = qs.find((x) => x.question === "What's in the backlog?");
  expect(q?.expectTool).toBe("search_work_items");
  // The matcher cannot require an argument to be missing, so only the tool is given.
  expect(q?.expectArgs?.text).toBeUndefined();
});

test("questions.json: 'most recently created' expects orderBy created, and a format question for #id is judged manually", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const qs = JSON.parse(readFileSync(fileURLToPath(new URL("./questions.json", import.meta.url)), "utf8")) as {
    question: string;
    expectTool: string | null;
    expectArgs?: Record<string, unknown>;
    note?: string;
  }[];
  const latest = qs.find((x) => x.question === "Which is the most recently created work item?");
  expect(latest?.expectTool).toBe("search_work_items");
  expect(latest?.expectArgs).toEqual({ orderBy: "created" });
  const format = qs.find((x) => x.expectTool === "search_work_items" && /#id/.test(x.note ?? ""));
  expect(format?.note).toMatch(/manually/);
});

test("questions.json: the backlog question about '123' expects an append, and 'how's it going?' after old history expects no tool", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const qs = JSON.parse(readFileSync(fileURLToPath(new URL("./questions.json", import.meta.url)), "utf8")) as {
    question: string;
    expectTool: string | null;
    expectArgs?: Record<string, unknown>;
    history?: { role: string; content: string }[];
    note?: string;
  }[];
  const append = qs.find((x) => x.question === "Can you add '123' to the description on userstory 2?");
  expect(append?.expectTool).toBe("propose_field_update");
  expect(append?.expectArgs).toMatchObject({ mode: "append" });
  const howIsIt = qs.find((x) => x.question === "how's it going?");
  expect(howIsIt?.expectTool).toBeNull();
  expect(howIsIt?.note).toMatch(/manually/);
  // The history has an old create request and only valid roles.
  expect(howIsIt?.history?.some((t) => t.role === "user" && /create/i.test(t.content))).toBe(true);
  for (const t of howIsIt?.history ?? []) expect(["user", "assistant"]).toContain(t.role);
});

test("questions.json: one question per new suggestion field (title, tags, state, priority)", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const qs = JSON.parse(readFileSync(fileURLToPath(new URL("./questions.json", import.meta.url)), "utf8")) as {
    expectTool: string | null;
    expectArgs?: Record<string, unknown>;
  }[];
  const fields = qs.filter((q) => q.expectTool === "propose_field_update").map((q) => q.expectArgs?.field);
  for (const f of ["System.Title", "System.Tags", "System.State", "Microsoft.VSTS.Common.Priority"]) {
    expect(fields).toContain(f);
  }
});

test("questions.json: one question per variant of move and link (one work item, with children, child, related, remove)", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const qs = JSON.parse(readFileSync(fileURLToPath(new URL("./questions.json", import.meta.url)), "utf8")) as {
    question: string;
    expectTool: string | null;
    expectArgs?: Record<string, unknown>;
  }[];
  const single = qs.find((q) => q.expectTool === "propose_field_update" && q.expectArgs?.field === "System.IterationPath");
  expect(single?.expectArgs?.newValue).toMatch(/\\/);
  const withChildren = qs.find((q) => q.expectTool === "propose_move_work_items");
  expect(withChildren?.expectArgs).toMatchObject({ includeChildren: true });
  const links = qs.filter((q) => q.expectTool === "propose_link").map((q) => q.expectArgs);
  expect(links).toContainEqual(expect.objectContaining({ type: "child" }));
  expect(links).toContainEqual(expect.objectContaining({ type: "related" }));
  expect(links).toContainEqual(expect.objectContaining({ action: "remove" }));
  // Link: never a self-link; the action is only add/remove.
  for (const a of links) {
    expect(a?.sourceId).not.toBe(a?.targetId);
    if (a?.action !== undefined) expect(["add", "remove"]).toContain(a.action);
  }
});

test("the eval prompt has the code rules because CHAT_TOOLS includes the code tools", async () => {
  const { EVAL_SYSTEM_PROMPT } = await import("./eval-prompt");
  const { CODE_RULE, CODE_CARD_RULE } = await import("@boardmate/shared/src/ai/engine/chat/chat-prompt");
  expect(EVAL_SYSTEM_PROMPT).toContain(CODE_RULE);
  expect(EVAL_SYSTEM_PROMPT).toContain(CODE_CARD_RULE);
});

test("the eval prompt has the reply-suggestions rule (the hub announces suggestions; only the first tool call is read)", async () => {
  const { EVAL_SYSTEM_PROMPT } = await import("./eval-prompt");
  const { SUGGESTIONS_RULE } = await import("@boardmate/shared/src/ai/engine/chat/chat-prompt");
  expect(EVAL_SYSTEM_PROMPT.endsWith(SUGGESTIONS_RULE)).toBe(true);
});

test("the eval prompt with insightsHelp: the help rule before the reply suggestions, as in the chat route", async () => {
  const { evalSystemPrompt, EVAL_SYSTEM_PROMPT } = await import("./eval-prompt");
  const { SUGGESTIONS_RULE } = await import("@boardmate/shared/src/ai/engine/chat/chat-prompt");
  const { insightsHelpRule } = await import("@boardmate/shared/src/ai/engine/insights/help-rule");
  const help = { check: "error-cases", workItemId: 3, title: "Missing error cases" } as const;
  expect(evalSystemPrompt()).toBe(EVAL_SYSTEM_PROMPT);
  expect(evalSystemPrompt(help).endsWith(`${insightsHelpRule(help, { suggestions: true })}\n${SUGGESTIONS_RULE}`)).toBe(true);
});

test("questions.json: Help me with Criteria not measurable and Missing error cases gives a suggestion in the acceptance criteria field after get_work_item", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const qs = JSON.parse(readFileSync(fileURLToPath(new URL("./questions.json", import.meta.url)), "utf8")) as {
    question: string;
    expectTool: string | null;
    expectArgs?: Record<string, unknown>;
    insightsHelp?: { check: string; workItemId: number };
    seedTools?: { name: string; args: Record<string, unknown>; result: string }[];
    rejectArgText?: Record<string, string[]>;
  }[];
  const help = qs.filter((q) => q.insightsHelp);
  expect(help.map((q) => q.insightsHelp?.check).sort()).toEqual(["error-cases", "error-cases", "testable-criteria"]);
  for (const q of help) {
    // The rule says: read the work item first. The eval reads only the first call, so the read is already done.
    expect(q.seedTools?.[0]).toMatchObject({ name: "get_work_item", args: { id: q.insightsHelp?.workItemId } });
    expect(JSON.parse(q.seedTools![0].result)).toHaveProperty("acceptanceCriteria");
    expect(q.expectTool).toBe("propose_field_update");
    expect(q.expectArgs).toMatchObject({ id: q.insightsHelp?.workItemId, field: "Microsoft.VSTS.Common.AcceptanceCriteria" });
  }
  for (const q of help.filter((q) => q.insightsHelp?.check === "error-cases")) {
    expect(q.expectArgs).toMatchObject({ mode: "append" });
    // The addition must not repeat the existing ones: each rejected text is in the work item's criteria.
    const ak = String(JSON.parse(q.seedTools![0].result).acceptanceCriteria);
    for (const t of q.rejectArgText?.newValue ?? []) expect(ak).toContain(t);
    expect(q.rejectArgText?.newValue?.length).toBeGreaterThan(0);
  }
});

test("the eval prompt has the source rules because CHAT_TOOLS includes the documentation tools", async () => {
  const { EVAL_SYSTEM_PROMPT } = await import("./eval-prompt");
  const { DOC_SOURCE_RULES } = await import("@boardmate/shared/src/ai/engine/chat/chat-prompt");
  expect(EVAL_SYSTEM_PROMPT).toContain(DOC_SOURCE_RULES);
});

test("parallel calls in the first round: a hit when any of them is the expected tool (the prompt asks for parallel reads)", () => {
  const both = { tool: "get_work_item", args: { id: 5 }, parallel: [{ tool: "get_work_item_comments", args: { id: 5 } }] };
  expect(matchesExpectation(both, { expectTool: "get_work_item_comments", expectArgs: { id: 5 } })).toBe(true);
  expect(matchesExpectation(both, { expectTool: "get_work_item", expectArgs: { id: 5 } })).toBe(true);
  expect(matchesExpectation(both, { expectTool: "search_work_items" })).toBe(false);
  // "No tool" is never met by a parallel call.
  expect(matchesExpectation(both, { expectTool: null })).toBe(false);
});
