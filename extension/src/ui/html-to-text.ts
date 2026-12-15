const BLOCK_ELEMENTS = "p,div,li,tr,h1,h2,h3,h4,h5,h6,blockquote,pre,ul,ol,table";

/**
 * The field's HTML (from ADO) → plain text. DOMParser gives an inert document without
 * a browsing context: scripts don't run and images don't load. The result is always
 * shown as text — never as HTML. Blocks and <br> become line breaks.
 * Shared by the chat's suggestion cards and the field panel's diff.

 */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,template,noscript").forEach((el) => el.remove());
  doc.querySelectorAll("br").forEach((el) => el.replaceWith("\n"));
  doc.querySelectorAll(BLOCK_ELEMENTS).forEach((el) => el.append("\n"));
  return (doc.body.textContent ?? "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
