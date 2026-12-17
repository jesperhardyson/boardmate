import { ProviderError } from "@boardmate/shared/src/ai/chat-provider";
import { expect, test } from "vitest";
import { AI_ERROR_CODES } from "@boardmate/shared/src/ai-error";
import { aiErrorText, classifyAiError } from "@boardmate/shared/src/ai/error-message";
import { CONNECTION } from "../i18n/en-connection";
import { fill } from "../i18n/en";
import { classifyForKey } from "./rejected-message";

test("a refused key says whose key it is", () => {
  expect(classifyForKey(new ProviderError("no", 401), "personal").message).toMatch(/didn't accept your key/);
  expect(classifyForKey(new ProviderError("no", 403), "shared").message).toMatch(/organization's shared key/);
});

test.each([401, 403])("with no key sent, a %i says the server needs a key", (status) => {
  const personal = classifyForKey(new ProviderError("no", status), "personal", false).message;
  expect(personal).toMatch(/needs a key/);
  expect(personal).toMatch(/Change key/);
  expect(personal).not.toMatch(/accept|refused the request with/);
  const shared = classifyForKey(new ProviderError("no", status), "shared", false).message;
  expect(shared).toMatch(/needs a key/);
  expect(shared).toMatch(/administrator/);
});

test("an AI error reads in the page's language by its code, with the wait when the service gave one", () => {
  globalThis.__bmStrings = {
    connection: { "CONNECTION.failed.ai-timeout": "Timeout (sv)", "CONNECTION.failed.overloadedIn": "Wait {n} (sv)" },
  };
  try {
    expect(classifyForKey(new ProviderError("slow", undefined, undefined, "timeout"), "personal").message).toBe("Timeout (sv)");
    const overloaded = new ProviderError("busy", 429, 12);
    expect(classifyForKey(overloaded, "personal").message).toBe("Wait 12 (sv)");
    // A code the translation lacks stays English.
    expect(classifyForKey(new ProviderError("x", 404), "personal").message).toBe(aiErrorText("ai-model"));
  } finally {
    globalThis.__bmStrings = undefined;
  }
});

test("the string file's English for every AI error is the engine's", () => {
  for (const code of AI_ERROR_CODES) expect(CONNECTION.failed[code], code).toBe(aiErrorText(code));
  const busy = new ProviderError("busy", 429, 7);
  expect(fill(CONNECTION.failed.overloadedIn, { n: 7 })).toBe(classifyAiError(busy).message);
});
