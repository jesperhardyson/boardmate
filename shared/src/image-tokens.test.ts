import { describe, expect, it } from "vitest";
import { imageTags, placeImages, splitImageTokens, stripImages, tokenizeImages } from "./image-tokens";

const A = '<img src="https://ado/_apis/wit/attachments/1?fileName=a.png" alt="a">';
const B = "<IMG SRC='https://ado/_apis/wit/attachments/2?fileName=b.png&amp;x=1' width=\"40\" style=\"x\" onerror=\"alert(1)\">";

describe("imageTags", () => {
  it("gives the tags in document order, case-insensitive", () => {
    expect(imageTags(`<p>x${A}</p><div>${B}</div>`)).toEqual([A, B]);
  });
  it("tolerates > in quoted attributes and ignores <imgx>", () => {
    const tag = '<img alt="a>b" src="https://x/y.png">';
    expect(imageTags(`<imgx>${tag}<image>`)).toEqual([tag]);
  });
  it("an unclosed tag at the end counts as an image and takes the rest", () => {
    expect(imageTags('a<img src="https://x/y.png')).toEqual(['<img src="https://x/y.png']);
  });
  it("no images → empty list", () => {
    expect(imageTags("<p>text</p>")).toEqual([]);
  });
});

describe("tokenizeImages / stripImages", () => {
  it("replaces images with markers on their own lines, without addresses", () => {
    const out = tokenizeImages(`<p>before${A}after</p>${B}`);
    expect(out).toBe("<p>before<br>[image 1]<br>after</p><br>[image 2]<br>");
    expect(out).not.toContain("http");
  });
  it("removes the images completely", () => {
    expect(stripImages(`<p>x${A}</p>${B}`)).toBe("<p>x</p>");
  });
  it("a data URI disappears too", () => {
    expect(tokenizeImages('<img src="data:image/png;base64,AAAA">')).toBe("<br>[image 1]<br>");
  });
});

describe("placeImages", () => {
  const current = `<p>x</p>${A}<p>y</p>${B}`;
  it("replaces markers with safe copies of the current images", () => {
    const r = placeImages("new<br>[image 2]<br>text<br>[Image 1]", current);
    expect(r.html).toBe(
      'new<br><img src="https://ado/_apis/wit/attachments/2?fileName=b.png&amp;x=1" width="40"><br>text<br>' +
        '<img src="https://ado/_apis/wit/attachments/1?fileName=a.png" alt="a">',
    );
    expect(r.lost).toBe(0);
  });
  it("removes unknown and repeated markers and counts lost images", () => {
    const r = placeImages("[image 1] [image 1] [image 9]", current);
    expect(r.html).toBe(`<img src="https://ado/_apis/wit/attachments/1?fileName=a.png" alt="a">  `);
    expect(r.lost).toBe(1);
  });
  it("without markers all images disappear", () => {
    expect(placeImages("text", current)).toEqual({ html: "text", lost: 2, count: 2 });
  });
  it("unsafe addresses are never placed and count as lost", () => {
    const bad = [
      '<img src="javascript:alert(1)">',
      '<img src="data:image/svg+xml;base64,AAAA">',
      "<img src='https://x/a\"b.png'>",
      "<img alt=x>",
      '<img src="//evil/x.png">',
    ].join("");
    const r = placeImages("[image 1][image 2][image 3][image 4][image 5]", bad);
    expect(r.html).toBe("");
    expect(r.lost).toBe(5);
  });
  it("an unquoted src with = is kept whole", () => {
    expect(placeImages("[image 1]", "<img src=https://x/a.png?x=1&y=2 alt=b>").html).toBe('<img src="https://x/a.png?x=1&y=2" alt="b">');
  });
  it("a data URI for a raster image is accepted", () => {
    expect(placeImages("[image 1]", '<img src="data:image/png;base64,iVBOR+/=">').html).toBe(
      '<img src="data:image/png;base64,iVBOR+/=">',
    );
  });
  it("unsafe alt/width are removed but the image is kept", () => {
    const r = placeImages("[image 1]", '<img src="https://x/a.png" alt="<b>" width="100%" height="20">');
    expect(r.html).toBe('<img src="https://x/a.png" height="20">');
  });
  it("the model's own img tags or addresses never become images", () => {
    // value is already escaped text (textToHtml); only markers become images.
    const r = placeImages("&lt;img src=&quot;https://evil/x.png&quot;&gt; [image 1]", "");
    expect(r.html).toBe("&lt;img src=&quot;https://evil/x.png&quot;&gt; ");
    expect(r.lost).toBe(0);
  });
});

describe("splitImageTokens", () => {
  it("splits the text into text and image numbers", () => {
    expect(splitImageTokens("a [image 1]\n[Image 12] b")).toEqual(["a ", 1, "\n", 12, " b"]);
  });
  it("without markers: the text as is", () => {
    expect(splitImageTokens("a [image x]")).toEqual(["a [image x]"]);
  });
});
