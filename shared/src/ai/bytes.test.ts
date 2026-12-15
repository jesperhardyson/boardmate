// @vitest-environment node
import { describe, expect, test } from "vitest";
import { base64UrlToUtf8, bytesToBase64, bytesToUtf8, concatBytes, randomHex, utf8ToBase64Url } from "./bytes";

// Each helper replaces Buffer code, so Buffer is the reference.

const TEXTS = ["", "plain", "\u00e5\u00e4\u00f6 \u00c5\u00c4\u00d6", "emoji 😀", '["id","/a b/c.md"]', "???>>>~~~"];

describe("utf8ToBase64Url", () => {
  test.each(TEXTS)("matches Buffer for %j", (text) => {
    expect(utf8ToBase64Url(text)).toBe(Buffer.from(text).toString("base64url"));
  });
});

describe("base64UrlToUtf8", () => {
  test.each(TEXTS)("round trips %j", (text) => {
    expect(base64UrlToUtf8(utf8ToBase64Url(text))).toBe(text);
  });

  test.each(["A", "AB", "ABC", "ABCDE", "_-_-_", "gICA"])("matches Buffer on the odd input %j, and never throws", (body) => {
    expect(base64UrlToUtf8(body)).toBe(Buffer.from(body, "base64url").toString("utf8"));
  });
});

describe("bytesToUtf8", () => {
  test.each([
    ["text", new TextEncoder().encode("\u00e5\u00e4\u00f6")],
    ["a cut character", new TextEncoder().encode("\u00e5").subarray(0, 1)],
    ["a byte order mark", new Uint8Array([0xef, 0xbb, 0xbf, 0x41])],
  ])("matches Buffer for %s", (_n, bytes) => {
    expect(bytesToUtf8(bytes)).toBe(Buffer.from(bytes).toString("utf8"));
  });
});

test("concatBytes keeps the order, and handles no chunks", () => {
  expect([...concatBytes([new Uint8Array([1, 2]), new Uint8Array([]), new Uint8Array([3])])]).toEqual([1, 2, 3]);
  expect(concatBytes([]).length).toBe(0);
});

test("randomHex gives two characters per byte, and differs between calls", () => {
  expect(randomHex(12)).toMatch(/^[0-9a-f]{24}$/);
  expect(randomHex(12)).not.toBe(randomHex(12));
});

test("bytesToBase64 matches Node's base64 for all byte values", () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  expect(bytesToBase64(all)).toBe(Buffer.from(all).toString("base64"));
  expect(bytesToBase64(new Uint8Array(0))).toBe("");
});
