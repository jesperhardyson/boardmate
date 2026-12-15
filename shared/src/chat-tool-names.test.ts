import { expect, test } from "vitest";
import { CHAT_TOOL_CLASSES, CHAT_TOOL_NAMES } from "./chat-tool-names";
import { CHAT_TOOLS } from "./ai/engine/chat/tools";

const toolNames = () => CHAT_TOOLS.map((t) => t.name).sort();

// The test question export view (extension) picks the expected tool from CHAT_TOOL_NAMES; the list must be
// exactly the chat's tools, otherwise names are offered that the eval marks "unknown tool".
test("CHAT_TOOL_NAMES is exactly the CHAT_TOOLS names", () => {
  expect([...CHAT_TOOL_NAMES].sort()).toEqual(toolNames());
});

// Every chat tool is classified: a new tool without a class in CHAT_TOOL_CLASSES fails here.
test("every chat tool has a class (read or proposal), and the map has no other names", () => {
  expect(Object.keys(CHAT_TOOL_CLASSES).sort()).toEqual(toolNames());
  for (const cls of Object.values(CHAT_TOOL_CLASSES)) expect(["read", "proposal"]).toContain(cls);
  const wrong = Object.entries(CHAT_TOOL_CLASSES).filter(([name, cls]) => name.startsWith("propose_") && cls !== "proposal");
  expect(wrong).toEqual([]);
});
