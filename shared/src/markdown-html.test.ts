import { test, expect } from "vitest";
import { markdownToHtml } from "./markdown-html";
import { sanitizeHtml } from "./sanitize-html";
import { textToHtml } from "./html";

test("a bulleted list becomes <ul><li>, with the paragraph before it as <p>", () => {
  expect(markdownToHtml("Criteria:\n- One\n* Two\n• Three")).toBe("<p>Criteria:</p><ul><li>One</li><li>Two</li><li>Three</li></ul>");
});

test("a numbered list becomes <ol><li>; empty lines between the items do not break the list", () => {
  expect(markdownToHtml("1. Sign in\n\n2) Open the work item\n3. Save")).toBe("<ol><li>Sign in</li><li>Open the work item</li><li>Save</li></ol>");
});

test("repro steps: indented lines and sub-bullets belong to the step, so the numbering does not restart", () => {
  expect(markdownToHtml("1. Sign in\n   Expected: the start page\n   - with the menu\n2. Save")).toBe(
    "<ol><li>Sign in<br>Expected: the start page<br>- with the menu</li><li>Save</li></ol>",
  );
  // A line without indentation after the list is a new paragraph.
  expect(markdownToHtml("- a\nText")).toBe("<ul><li>a</li></ul><p>Text</p>");
});

test("bold and italic inside text; CRLF is treated as a line break", () => {
  expect(markdownToHtml("This is **important**, *a bit* and a*b*c\r\n**two words**")).toBe(
    "This is <strong>important</strong>, <em>a bit</em> and a*b*c<br><strong>two words</strong>",
  );
});

test("paragraphs are separated by empty lines; line breaks inside a paragraph become <br>; headings become <h3>", () => {
  expect(markdownToHtml("## Background\nLine one\nline two\n\nNew paragraph\n- item\nAfter the list")).toBe(
    "<h3>Background</h3><p>Line one<br>line two</p><p>New paragraph</p><ul><li>item</li></ul><p>After the list</p>",
  );
});

test("plain text without markdown stays as before (textToHtml), without <p> around a single paragraph", () => {
  for (const s of ["New description", "Line one\nline two", "5 * 3 = 15 and a_b_c", "#123 is done", ""]) {
    expect(markdownToHtml(s)).toBe(textToHtml(s));
  }
});

test("image markers stay as text (placeImages turns them into images), on their own line as their own paragraph", () => {
  expect(markdownToHtml("Before\n\n[image 1]\n\nAfter")).toBe("<p>Before</p><p>[image 1]</p><p>After</p>");
  expect(markdownToHtml("- [image 2]")).toBe("<ul><li>[image 2]</li></ul>");
});

test("XSS: all model text is escaped; only our own tags without attributes", () => {
  const attacks = [
    "<script>alert(1)</script>",
    "**<img src=x onerror=alert(1)>**",
    "- <a href=\"javascript:alert(1)\">click</a>",
    "`</code><script>x</script>`",
    "*\"><svg onload=alert(1)>*",
    "1. <iframe src=//evil>",
    "&lt;script&gt; and &amp;",
  ];
  for (const a of attacks) {
    const html = markdownToHtml(a);
    expect(html).not.toMatch(/<(?!\/?(?:p|ul|ol|li|strong|em|h3|br)>)/);
    // The output is already a fixed point for the allowlist: sanitizing changes nothing.
    expect(sanitizeHtml(html)).toBe(html);
  }
});

test("incorrect nesting never occurs: the output is a fixed point for the allowlist", () => {
  for (const s of ["**a *b** c*", "**bold `code** x`", "*a **b* c**", "***x***", "** not bold **", "- **incomplete", "#\n# \n1.\n-"]) {
    const html = markdownToHtml(s);
    expect(sanitizeHtml(html)).toBe(html);
  }
});
