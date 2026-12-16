import { expect, test } from "vitest";
import { authorization, describeVersions, fetchExtension, validationState } from "./marketplace-validation.mjs";

const VALIDATED = 4;

test("a version with the Validated flag and no message is valid", () => {
  const ext = { versions: [{ version: "0.1.12", flags: VALIDATED }] };
  expect(validationState(ext, "0.1.12")).toEqual({ state: "valid" });
});

test("a version without the Validated flag is pending", () => {
  const ext = { versions: [{ version: "0.1.12", flags: 0 }] };
  expect(validationState(ext, "0.1.12")).toEqual({ state: "pending" });
});

test("a validation message means the Marketplace rejected the version", () => {
  const ext = { versions: [{ version: "0.1.12", flags: 0, validationResultMessage: "SVG file types are not supported" }] };
  expect(validationState(ext, "0.1.12")).toEqual({ state: "invalid", message: "SVG file types are not supported" });
});

test("a response without versions (the case that crashes tfx) counts as pending, not as a crash", () => {
  expect(validationState({}, "0.1.12")).toEqual({ state: "pending" });
  expect(validationState(undefined, "0.1.12")).toEqual({ state: "pending" });
});

test("only the requested version counts", () => {
  const ext = { versions: [{ version: "0.1.7", flags: 0, validationResultMessage: "old error" }, { version: "0.1.12", flags: VALIDATED }] };
  expect(validationState(ext, "0.1.12")).toEqual({ state: "valid" });
  expect(validationState(ext, "0.1.13")).toEqual({ state: "pending" });
});

test("describeVersions lists what the gallery returned, newest first, without secrets", () => {
  const ext = { versions: [{ version: "0.1.14", flags: 0 }, { version: "0.1.7", flags: 0, validationResultMessage: "SVG not supported" }] };
  expect(describeVersions(ext)).toBe("0.1.14 (flags 0), 0.1.7 (flags 0, rejected: SVG not supported)");
  expect(describeVersions({})).toBe("no versions in the response");
});

test("the gallery's REST API sends flags as text ('validated', or a comma list), which counts too", () => {
  expect(validationState({ versions: [{ version: "0.1.21", flags: "validated" }] }, "0.1.21")).toEqual({ state: "valid" });
  expect(validationState({ versions: [{ version: "0.1.21", flags: "none, validated" }] }, "0.1.21")).toEqual({ state: "valid" });
  expect(validationState({ versions: [{ version: "0.1.21", flags: "none" }] }, "0.1.21")).toEqual({ state: "pending" });
});

const answer = (status, body = {}) => async () => new Response(JSON.stringify(body), { status });

test("a 5xx or a network error from the gallery is transient (null: poll again), a 4xx fails", async () => {
  expect(await fetchExtension("P", "e", "t", answer(503))).toBeNull();
  expect(await fetchExtension("P", "e", "t", async () => { throw new TypeError("fetch failed"); })).toBeNull();
  expect(await fetchExtension("P", "e", "t", answer(200, { versions: [] }))).toEqual({ versions: [] });
  // 404 (not listed yet) and 429 (throttled) are polled again too.
  expect(await fetchExtension("P", "e", "t", answer(404))).toBeNull();
  expect(await fetchExtension("P", "e", "t", answer(429))).toBeNull();
  await expect(fetchExtension("P", "e", "t", answer(403))).rejects.toThrow("Marketplace answered 403");
  await expect(fetchExtension("P", "e", "t", answer(401))).rejects.toThrow("Marketplace answered 401");
});

test("an Entra ID token (a JWT) is sent as Bearer, a PAT as Basic", async () => {
  const jwt = "eyJ0eXAiOiJKV1QifQ.eyJzdWIiOiJ4In0.c2ln";
  expect(authorization(jwt)).toBe(`Bearer ${jwt}`);
  expect(authorization("abc123pat")).toBe("Basic " + Buffer.from(":abc123pat").toString("base64"));
  let sent;
  await fetchExtension("P", "e", jwt, async (_url, init) => {
    sent = init.headers.Authorization;
    return new Response("{}", { status: 200 });
  });
  expect(sent).toBe(`Bearer ${jwt}`);
});
