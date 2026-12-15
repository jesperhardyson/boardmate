import { useEffect } from "preact/hooks";
import * as SDK from "azure-devops-extension-sdk";

/** Space under the More actions menu so its shadow and bottom edge aren't clipped. */
const MENU_MARGIN_PX = 8;

/**
 * ADO's work-item-form-group panels get a tight default height unless
 * the extension asks the host to adjust the size itself (SDK.resize()).
 * Observes the document's size and calls it every time the content
 * grows/shrinks (new prompt cards, the output box shows).
 *
 * The "More actions" menu is absolutely positioned and so isn't counted in the body's
 * height: while it's open, the iframe gets at least the height to the menu's bottom edge
 * + 8 px (otherwise the menu is clipped and gets its own scrollbar). The menu opens and
 * closes without the body changing size, so DOM changes are observed too.
 */
export function useAutoResize(): void {
  useEffect(() => {
    const resize = () => {
      const menu = document.querySelector<HTMLElement>(".more-menu");
      if (!menu) {
        SDK.resize();
        return;
      }
      const needed = Math.ceil(fitMenu(menu) + window.scrollY + MENU_MARGIN_PX);
      SDK.resize(undefined, Math.max(document.body.scrollHeight, needed));
    };
    // The host grew (or shrank) the iframe: the open menu fits itself again.
    const refit = () => {
      const menu = document.querySelector<HTMLElement>(".more-menu");
      if (menu) fitMenu(menu);
    };
    resize();
    window.addEventListener("resize", refit);
    const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : undefined;
    resizeObserver?.observe(document.body);
    // Only when elements are added/removed (the menu, rows in it) — not on every
    // text delta in an ongoing stream.

    const mutationObserver = new MutationObserver(resize);
    mutationObserver.observe(document.body, { childList: true, subtree: true });
    return () => {
      window.removeEventListener("resize", refit);
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
    };
  }, []);
}

/** Less room than this under the menu's top: it opens upwards when there is more room above. */
const MENU_MIN_PX = 160;
/** The gap between the button and the menu (top/bottom: calc(100% + 4px)). */
const MENU_GAP_PX = 4;

/**
 * ADO doesn't always give the panel the height it asks for (the group sits low on the form,
 * B4): the menu then fits in the iframe as it is — upwards when there is more room above the
 * button, and scrolling within the room it has. Measures the menu's natural size first and
 * returns its bottom edge, so the host is still asked for the full height.
 */
function fitMenu(menu: HTMLElement): number {
  menu.classList.remove("is-up");
  menu.style.maxHeight = menu.style.overflowY = "";
  const { top, bottom } = menu.getBoundingClientRect();
  if (bottom + MENU_MARGIN_PX > window.innerHeight) {
    const below = window.innerHeight - top - MENU_MARGIN_PX;
    const above = (menu.parentElement?.getBoundingClientRect().top ?? 0) - MENU_MARGIN_PX - MENU_GAP_PX;
    const up = below < MENU_MIN_PX && above > below;
    menu.classList.toggle("is-up", up);
    menu.style.maxHeight = `${Math.max(up ? above : below, 0)}px`;
    menu.style.overflowY = "auto";
  }
  return bottom;
}
