import { ProviderError } from "@boardmate/shared/src/ai/chat-provider";
import { expect, test } from "vitest";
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
