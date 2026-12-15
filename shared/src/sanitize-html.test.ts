import { test, expect } from "vitest";
import { sanitizeHtml, sanitizedTree, type SafeNode } from "./sanitize-html";

/** Cases both sanitizeHtml and sanitizedTree must handle: [name, input, expected HTML]. */
const CASES: [string, string, string][] = [
  ["<a href> disappears but the text remains", '<p>See <a href="javascript:alert(1)">the link</a>.</p>', "<p>See the link.</p>"],
  ["<img onerror> disappears", 'before<img src=x onerror="alert(1)">after', "beforeafter"],
  ["<script> disappears with its content", "a<script>alert('<p>')</script>b<SCRIPT type=x>c</ScRiPt >d", "abd"],
  ["<style> disappears with its content", "<style>p{color:red}</style><p>x</p>", "<p>x</p>"],
  ["<p style> becomes <p>", '<p style="color:red" class=a>x</p>', "<p>x</p>"],
  ["unbalanced nesting is balanced", "<p><strong>a<em>b</p>c</em></strong>", "<p><strong>a<em>b</em></strong></p>c"],
  ["open tags are closed at the end", "<ul><li>a<li>b", "<ul><li>a<li>b</li></li></ul>"],
  ["an unpaired closing tag is ignored", "</p>a</ul>", "a"],
  ["&lt;script&gt; is left as text", "&lt;script&gt;alert(1)&lt;/script&gt;", "&lt;script&gt;alert(1)&lt;/script&gt;"],
  ["common and numeric entities are normalized", "&quot;a&#39;&#65;&#x42;&amp;", "&quot;a'AB&amp;"],
  ["nbsp, apos, ndash and mdash are decoded", "a&nbsp;b&apos;c&ndash;d&mdash;e", "a\u00a0b'c\u2013d\u2014e"],
  ["other entities become text", "&copy;&#0;&#xZZ;&constructor;", "&amp;copy;&amp;#0;&amp;#xZZ;&amp;constructor;"],
  ["comments are removed", "a<!-- <script>x</script> -->b<!-- never closed", "ab"],
  ["br is handled as self-closing", "a<br>b<br/>c<BR />d</br>", "a<br>b<br>c<br>d"],
  ["unknown tags are removed, the text is kept", "<div><span>a</span><iframe src=x>hidden</iframe><h3>b</h3></div>", "a<h3>b</h3>"],
  ["attribute with > inside quotes", '<p title="a>b">x</p>', "<p>x</p>"],
  ["stray < and > become text", "1 < 2 > 0 <3 </ x>y", "1 &lt; 2 &gt; 0 &lt;3 y"],
  ["an incomplete tag at the end is removed", "a<p class='x", "a"],
  ["all allowed tags", "<p><ul><ol><li><strong><em><b><i><h3><h4><code><pre>x", "<p><ul><ol><li><strong><em><b><i><h3><h4><code><pre>x</pre></code></h4></h3></i></b></em></strong></li></ol></ul></p>"],
];

for (const [name, input, expected] of CASES) {
  test(`sanitizeHtml: ${name}`, () => {
    expect(sanitizeHtml(input)).toBe(expected);
  });
  test(`sanitizedTree: ${name}`, () => {
    expect(render(sanitizedTree(input))).toBe(expected);
  });
}

test("sanitizedTree gives nodes with tag and children or plain text", () => {
  expect(sanitizedTree('<p class="x">a &amp; <b>b</b></p><a>c</a>d')).toEqual<SafeNode[]>([
    { tag: "p", children: [{ text: "a & " }, { tag: "b", children: [{ text: "b" }] }] },
    { text: "cd" },
  ]);
});

test("sanitizedTree: &lt;script&gt; becomes a text node", () => {
  expect(sanitizedTree("&lt;script&gt;")).toEqual([{ text: "<script>" }]);
});

test("sanitizeHtml is linear and tolerates deep nesting", () => {
  const deep = "<b>".repeat(100_000) + "x";
  const start = Date.now();
  const out = sanitizeHtml(
    deep + "&".repeat(200_000) + "&a".repeat(100_000) + ";" + "<!--".repeat(10_000) + "<p a='".repeat(10_000),
  );
  expect(Date.now() - start).toBeLessThan(300);
  expect(out).toContain("x");
});

/** Independent serialization of the tree, so the tree tests do not rely on sanitizeHtml. */
function render(nodes: SafeNode[]): string {
  return nodes
    .map((n) =>
      "text" in n
        ? n.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
        : n.tag === "br"
          ? "<br>"
          : `<${n.tag}>${render(n.children)}</${n.tag}>`,
    )
    .join("");
}
