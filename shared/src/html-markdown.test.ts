import { test, expect } from "vitest";
import { htmlToMarkdown, looksLikeHtml, prepareHtmlFieldText } from "./html-markdown";
import { markdownToHtml } from "./markdown-html";
import { sanitizeHtml } from "./sanitize-html";

test("looksLikeHtml: tags the model writes count, markdown and stray < do not", () => {
  for (const s of ["<ul><li>a</li></ul>", "Text<br>line", "<p>Paragraph</p>", "**a** and <strong>b</strong>", "<script>x</script>", "<DIV>a</DIV>"]) {
    expect(looksLikeHtml(s), s).toBe(true);
  }
  for (const s of ["- a\n- b", "5 < 6 and 7 > 3", "Given <condition> when", "a<b", "**bold**", ""]) {
    expect(looksLikeHtml(s), s).toBe(false);
  }
});

test("the list from the test (Given/When/Then as li) becomes a markdown list", () => {
  expect(htmlToMarkdown("<ul><li>Given the user has a report open </li><li>When the export starts </li><li>Then a PDF is created</li></ul>")).toBe(
    "- Given the user has a report open\n- When the export starts\n- Then a PDF is created",
  );
});

test("several lists, paragraphs, headings, numbered lists and inline formatting", () => {
  const html =
    "<h3>Error cases</h3><p>Intro with <strong>bold</strong> and <em>italic</em><br>line two</p>" +
    "<ol>\n<li>One</li>\n<li>Two</li></ol><ul><li>Three</li></ul>";
  expect(htmlToMarkdown(html)).toBe("### Error cases\n\nIntro with **bold** and *italic*\nline two\n\n1. One\n2. Two\n\n- Three");
});

test("nested lists and paragraphs in a bullet become indented continuation lines", () => {
  expect(htmlToMarkdown("<ul><li><p>Given A</p><ul><li>When B</li></ul></li><li>C<br>D</li></ul>")).toBe(
    "- Given A\n  - When B\n- C\n  D",
  );
});

test("mixed: text before a list stays as its own paragraph; div becomes a line break", () => {
  expect(htmlToMarkdown("Error cases:\n<ul><li>a</li></ul>")).toBe("Error cases:\n\n- a");
  expect(htmlToMarkdown("<div>Line one</div><div>Line two</div>")).toBe("Line one\nLine two");
});

test("inline tags only: the line breaks in the text are kept", () => {
  expect(htmlToMarkdown("Line <strong>one</strong>\nLine two")).toBe("Line **one**\nLine two");
});

test("XSS: scripts, on* attributes and javascript: links disappear; the result is safe as HTML", () => {
  const html =
    '<p onclick="alert(1)">Text</p><script>alert(2)</script><a href="javascript:alert(3)">link</a>' +
    '<img src=x onerror="alert(4)"><iframe src="https://x"></iframe><style>p{}</style><li onmouseover="x()">item</li>';
  const md = htmlToMarkdown(html);
  expect(md).not.toMatch(/alert|onclick|onerror|javascript|script|iframe|onmouseover|<|>/i);
  expect(md).toContain("Text");
  expect(md).toContain("link");
  expect(md).toContain("- item");
  const out = markdownToHtml(md);
  expect(sanitizeHtml(out)).toBe(out);
});

test("entities are decoded to text, and markdownToHtml escapes them again", () => {
  const md = htmlToMarkdown("<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; more</p>");
  expect(md).toBe("<script>alert(1)</script> & more");
  expect(markdownToHtml(md)).toBe("&lt;script&gt;alert(1)&lt;/script&gt; &amp; more");
});

test("prepareHtmlFieldText: HTML becomes markdown, and on append existing blocks are removed", () => {
  const current =
    "<div>Given the user has a report open</div><div>When the user selects Export</div><div>Then a PDF is downloaded</div>";
  const value =
    "<ul><li>Given the user has a report open </li><li>When the user selects Export</li><li>Then a PDF is downloaded</li></ul>" +
    "<ul><li>Given an empty report</li><li>Then a message is shown</li></ul>";
  expect(prepareHtmlFieldText(value, { mode: "append", currentHtml: current })).toEqual({
    text: "- Given an empty report\n- Then a message is shown",
    wasHtml: true,
    removed: 1,
    nothingNew: false,
  });
  const oneLine = "<p>Given the user has a report open, when the user selects Export, then a PDF is downloaded</p>";
  expect(prepareHtmlFieldText(oneLine, { mode: "append", currentHtml: current }).nothingNew).toBe(true);
  // replace and unknown current value: no duplicate check; markdown is left untouched.
  expect(prepareHtmlFieldText(value, { mode: "replace", currentHtml: current }).removed).toBe(0);
  expect(prepareHtmlFieldText("- a\n- b", { mode: "append" })).toEqual({ text: "- a\n- b", wasHtml: false, removed: 0, nothingNew: false });
});

test("image markers and empty tags", () => {
  expect(htmlToMarkdown("<p>[image 1]</p><p></p><ul><li> </li></ul>")).toBe("[image 1]");
  expect(htmlToMarkdown("<p> </p>")).toBe("");
});
