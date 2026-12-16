import { test, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { brandAvatar, brandMark } from "./brand";

// vitest runs from the repo root (jsdom gives no file: URL in import.meta.url).
const svgFile = (name: string) => readFileSync(resolve("design/logo", name), "utf8");
const decode = (uri: string) => decodeURIComponent(uri.replace(/^data:image\/svg\+xml,/, ""));
const fills = (svg: string) => [...svg.matchAll(/(?:fill|stroke)=['"](#[0-9a-f]{6})['"]/g)].map((m) => m[1]);
const paths = (svg: string) => [...svg.matchAll(/ d=['"]([^'"]+)['"]/g)].map((m) => m[1]);

afterEach(() => {
  document.body.style.background = "";
});

test("brandAvatar: the light avatar is a data URI with the same drawing and colours as boardmate-avatar.svg", () => {
  const uri = brandAvatar(false);
  expect(uri).toMatch(/^data:image\/svg\+xml,/);
  const file = svgFile("boardmate-avatar.svg");
  expect(paths(decode(uri))).toEqual(paths(file));
  expect(fills(decode(uri))).toEqual(fills(file));
});

test("brandAvatar: the dark variant matches boardmate-avatar-dark.svg", () => {
  const file = svgFile("boardmate-avatar-dark.svg");
  expect(paths(decode(brandAvatar(true)))).toEqual(paths(file));
  expect(fills(decode(brandAvatar(true)))).toEqual(fills(file));
});

test("brandMark: light and dark match boardmate-mark.svg and boardmate-mark-dark.svg", () => {
  for (const [dark, name] of [[false, "boardmate-mark.svg"], [true, "boardmate-mark-dark.svg"]] as const) {
    const file = svgFile(name);
    expect(paths(decode(brandMark(dark))), name).toEqual(paths(file));
    expect(fills(decode(brandMark(dark))), name).toEqual(fills(file));
  }
});

test("without an argument the variant follows the ADO theme (the page surface's lightness)", () => {
  document.body.style.background = "rgb(255, 255, 255)";
  expect(brandAvatar()).toBe(brandAvatar(false));
  expect(brandMark()).toBe(brandMark(false));
  document.body.style.background = "rgb(30, 30, 30)";
  expect(brandAvatar()).toBe(brandAvatar(true));
  expect(brandMark()).toBe(brandMark(true));
  // Dark: a mint circle behind teal cards.
  expect(fills(decode(brandAvatar()))[0]).toBe("#bfe8dc");
});

test("a transparent page (no theme applied yet) counts as light", () => {
  document.body.style.background = "transparent";
  expect(brandAvatar()).toBe(brandAvatar(false));
});

test("brandAvatar: built once per theme (the chat reads it on every render)", () => {
  const encode = vi.spyOn(globalThis, "encodeURIComponent");
  const light = brandAvatar(false);
  const dark = brandAvatar(true);
  encode.mockClear();
  expect(brandAvatar(false)).toBe(light);
  expect(brandAvatar(true)).toBe(dark);
  expect(encode).not.toHaveBeenCalled();
  encode.mockRestore();
});
