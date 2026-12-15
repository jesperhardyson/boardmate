import { test, expect } from "vitest";
import { textToHtml } from "./html";

test("textToHtml escapes & < > \" and turns line breaks into <br>", () => {
  expect(textToHtml('a < b & "c"\nline two')).toBe("a &lt; b &amp; &quot;c&quot;<br>line two");
});

test("textToHtml handles CRLF and multiple lines", () => {
  expect(textToHtml("one\r\ntwo\nthree > four")).toBe("one<br>two<br>three &gt; four");
});

test("textToHtml is exported from the package index", async () => {
  const index = await import("./index");
  expect(index.textToHtml).toBe(textToHtml);
});
