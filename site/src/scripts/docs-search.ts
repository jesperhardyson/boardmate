// Filters the /docs page list by title and summary as you type. The list is complete without this script; the search
// box only appears when it runs.

const box = document.querySelector<HTMLElement>("[data-docs-search]");
const input = box?.querySelector<HTMLInputElement>("input");
const status = document.querySelector<HTMLElement>("[data-docs-status]");
const empty = document.querySelector<HTMLElement>("[data-docs-empty]");
const cards = [...document.querySelectorAll<HTMLElement>("[data-docs-card]")];

if (box && input && status && empty) {
  box.hidden = false;
  let timer: number | undefined;

  const apply = (): void => {
    const words = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const card of cards) {
      let inCard = 0;
      for (const item of card.querySelectorAll<HTMLElement>("[data-docs-item]")) {
        const text = item.dataset.text ?? "";
        const match = words.every((w) => text.includes(w));
        item.hidden = !match;
        if (match) inCard++;
      }
      card.hidden = inCard === 0;
      shown += inCard;
    }
    empty.hidden = shown > 0;
    window.clearTimeout(timer);
    // Announce the count after typing pauses, not on every key.
    timer = window.setTimeout(() => {
      status.textContent = words.length === 0 ? "" : shown === 1 ? "1 page matches" : `${shown} pages match`;
    }, 400);
  };

  input.addEventListener("input", apply);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && input.value) {
      input.value = "";
      apply();
    }
  });
}
