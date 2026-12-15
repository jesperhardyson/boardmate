// The site header (layouts/Base.astro): a hairline once the page has scrolled, and a menu button on narrow screens.
// Without this script the header still works: no hairline, and the links wrap onto a second row on phones.

const header = document.querySelector<HTMLElement>("[data-header]");
const button = header?.querySelector<HTMLButtonElement>("[data-menu-btn]");
const nav = header?.querySelector<HTMLElement>("#site-nav");

if (header) {
  let ticking = false;
  const update = (): void => {
    header.classList.toggle("is-scrolled", window.scrollY > 4);
    ticking = false;
  };
  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    },
    { passive: true },
  );
  update();
}

if (header && button && nav) {
  const narrow = window.matchMedia("(max-width: 860px)");
  header.classList.add("has-menu");
  button.hidden = false;

  const setOpen = (open: boolean, { focusFirst = false, returnFocus = false } = {}): void => {
    header.classList.toggle("menu-open", open);
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", open ? "Close menu" : "Menu");
    if (open && focusFirst) nav.querySelector<HTMLAnchorElement>("a")?.focus();
    else if (!open && returnFocus) button.focus();
  };

  // Opened from the keyboard (a click with detail 0), focus moves to the first link; a tap leaves focus on the button.
  button.addEventListener("click", (event) =>
    setOpen(!header.classList.contains("menu-open"), { focusFirst: event.detail === 0 }),
  );

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && header.classList.contains("menu-open")) setOpen(false, { returnFocus: true });
  });

  // Close when a link is followed (in-page anchors included), or when focus or a click leaves the header.
  nav.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).closest("a")) setOpen(false);
  });
  document.addEventListener("click", (event) => {
    if (header.classList.contains("menu-open") && !header.contains(event.target as Node)) setOpen(false);
  });
  header.addEventListener("focusout", (event) => {
    // A null relatedTarget (a tap on a non-focusable spot, a window switch) says nothing about where focus went:
    // the document click handler above closes the menu for a click outside, so only a known outside element counts.
    const next = event.relatedTarget as Node | null;
    if (header.classList.contains("menu-open") && next && !header.contains(next)) setOpen(false);
  });

  narrow.addEventListener("change", () => {
    if (!narrow.matches) setOpen(false);
  });
}
