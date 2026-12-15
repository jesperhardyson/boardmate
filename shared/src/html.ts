/**
 * Makes plain text safe for an HTML field in ADO and keeps line breaks:
 * `& < > "` are escaped and line breaks become `<br>`. A single implementation for
 * the child generator and the append in the chat, so
 * what gets written is what the preview showed.
 */
export function textToHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r?\n/g, "<br>");
}
