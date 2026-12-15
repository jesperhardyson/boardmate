import type { RefObject } from "preact";
import { useLayoutEffect } from "preact/hooks";
import * as SDK from "azure-devops-extension-sdk";

/** The dialog's width: 1,000 px but at most 90% of the screen. */
const MAX_WIDTH = 1000;
const WIDTH_SHARE = 0.9;
/** The height follows the content but at most 85% of the screen; the rest scrolls inside the dialog. */
const HEIGHT_SHARE = 0.85;
const MIN_HEIGHT = 240;
/** The narrowest width a visible-width cap may set (below that the columns stack anyway). */
const MIN_WIDTH = 320;
/** The host dialog's horizontal content padding (like its title's): the iframe starts after it on the left, so the
 * same amount comes off a capped width to leave a matching margin on the right. */
const HOST_GUTTER = 20;
/** Fallback height when the screen's dimensions are missing (0 in some embeddings). */
const FALLBACK_MAX_HEIGHT = 720;

/**
 * The size the dialog asks the host for. The iframe can't read the host page's window (different origin),
 * so the cap is computed against the screen's available area; the host can also limit the dialog itself, and then
 * the content scrolls inside the iframe.
 */
export function dialogSize(
  contentHeight: number,
  avail: { width: number; height: number },
  /** The width the host actually shows (its window can be narrower than the screen); missing = no cap. */
  visibleWidth?: number,
): { width: number; height: number } {
  const wanted = avail.width > 0 ? Math.min(MAX_WIDTH, Math.floor(avail.width * WIDTH_SHARE)) : MAX_WIDTH;
  const width = visibleWidth ? Math.min(wanted, Math.max(MIN_WIDTH, Math.floor(visibleWidth))) : wanted;
  const maxHeight = avail.height > 0 ? Math.floor(avail.height * HEIGHT_SHARE) : FALLBACK_MAX_HEIGHT;
  const height = Math.min(maxHeight, Math.max(MIN_HEIGHT, Math.ceil(contentHeight)));
  return { width, height };
}

/**
 * ADO's host dialogs (layout.openCustomDialog) have no size options: the dialog follows the iframe's
 * size, which the extension requests with SDK.resize(). Without it the dialog gets the host's default size and
 * the content is clipped. Measures the content element (its natural height, not the scroll container's) and requests
 * the size again when the content changes, e.g. when the AI analysis arrives.
 *
 * A layout effect, so the first request is made during mount: a plain useEffect runs on preact's deferred
 * after-paint timer, which can fire after the dialog (or a test) is gone. After unmount nothing is requested.
 */
export function useDialogSize(content: RefObject<HTMLElement>, enabled = true): void {
  useLayoutEffect(() => {
    if (!enabled) return;
    let last = "";
    let disposed = false;
    // The width the host shows of the iframe: it caps the dialog at its own window, which the iframe can't read
    // (another origin), so a request against the screen can be wider than what's visible and the right part is cut off.
    let visible: number | undefined;
    // The width last asked for: a clip only counts once the host has given the iframe that width.
    let requested = 0;
    const resize = () => {
      const el = content.current;
      if (disposed || !el) return;
      const scr = typeof screen === "object" && screen ? screen : undefined;
      const size = dialogSize(el.getBoundingClientRect().height, { width: scr?.availWidth ?? 0, height: scr?.availHeight ?? 0 }, visible);
      const key = `${size.width}x${size.height}`;
      if (key === last) return;
      last = key;
      requested = size.width;
      SDK.resize(size.width, size.height);
    };
    resize();
    const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : undefined;
    if (content.current) resizeObserver?.observe(content.current);
    // DOM changes too, in case ResizeObserver is missing or misses a change.
    const mutationObserver = new MutationObserver(resize);
    if (content.current) mutationObserver.observe(content.current, { childList: true, subtree: true });
    // An IntersectionObserver sees the host's clipping across origins: a visible width below the request caps it.
    const intersectionObserver =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver(
            (entries) => {
              const w = entries.at(-1)?.intersectionRect.width ?? 0;
              // Cut off on the right by more than the host's own padding (a window narrower than the request): ask once
              // for what's visible minus the gutter. Once only: the host keeps clipping about its padding whatever the
              // width, and re-applying that ran away down to the minimum width (live 2026-10-28).
              // Only once the iframe has the requested width: before that, the host's default width makes any clip look
              // large (live 2026-10-28: dialogs capped at ~420 px).
              const applied = Math.abs(window.innerWidth - requested) <= 1;
              if (visible === undefined && applied && w > 0 && window.innerWidth - w > HOST_GUTTER * 2) {
                visible = w - HOST_GUTTER;
                resize();
              }
            },
            { threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
          )
        : undefined;
    if (content.current) intersectionObserver?.observe(content.current);
    // When the host resizes the iframe (our request taking effect), observe again for a fresh report of what's visible.
    const reobserve = () => {
      const el = content.current;
      if (!el || !intersectionObserver) return;
      intersectionObserver.unobserve(el);
      intersectionObserver.observe(el);
    };
    window.addEventListener("resize", reobserve);
    return () => {
      disposed = true;
      window.removeEventListener("resize", reobserve);
      intersectionObserver?.disconnect();
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
    };
  }, [content, enabled]);
}
