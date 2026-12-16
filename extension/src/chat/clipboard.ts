/** Classic copying via a hidden text area — fallback when the Clipboard API is denied. */
function copyViaTextarea(text: string): boolean {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.setAttribute("data-copy-buffer", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  // Focus goes to the text area for the copy; it goes back afterwards (keyboard users stay on the Copy button).
  const previous = document.activeElement;
  document.body.appendChild(ta);
  try {
    ta.focus();
    ta.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    ta.remove();
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
  }
}

/**
 * Copies `text` and calls `done(ok)`. ADO's host page doesn't always delegate
 * clipboard-write to the extension's iframe, so the modern API can be missing
 * or rejected. Fallback: hidden text area + execCommand("copy"), which works in
 * iframes on a click (hence synchronous when the API is missing).
 */
export function copyText(text: string, done: (ok: boolean) => void): void {
  const fallback = () => done(copyViaTextarea(text));
  if (!navigator.clipboard?.writeText) {
    fallback();
    return;
  }
  navigator.clipboard.writeText(text).then(() => done(true), fallback);
}
