import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/preact";
import { PromptLibrary, type PromptLibraryTemplate } from "./PromptLibrary";

const templates: PromptLibraryTemplate[] = [
  {
    id: "default-description",
    feature: "description",
    title: "Write description",
    description: "Generates a description from the title.",
    provenance: "standard",
  },
  {
    id: "p-ac-1",
    feature: "acceptance",
    title: "Acceptance criteria — project template",
    description: "The project's own template for acceptance criteria.",
    provenance: "project",
  },
];

test("the search box filters the list on title and description", () => {
  render(<PromptLibrary templates={templates} onSelect={vi.fn()} />);
  screen.getByText("Write description");
  screen.getByText("Acceptance criteria — project template");

  fireEvent.input(screen.getByLabelText("Search templates"), { target: { value: "project template" } });

  expect(screen.queryByText("Write description")).toBeNull();
  screen.getByText("Acceptance criteria — project template");
});

test("the search box also matches the field tag, not just title/description", () => {
  const withTaggedTemplate: PromptLibraryTemplate[] = [
    ...templates,
    {
      id: "r-1",
      feature: "repro",
      title: "Numbered steps",
      description: "A completely different word in the description.",
      provenance: "standard",
    },
  ];
  render(<PromptLibrary templates={withTaggedTemplate} onSelect={vi.fn()} />);
  fireEvent.input(screen.getByLabelText("Search templates"), { target: { value: "repro steps" } });
  screen.getByText("Numbered steps");
  expect(screen.queryByText("Write description")).toBeNull();
});

test("0 search matches shows a different message than 0 available prompts", () => {
  render(<PromptLibrary templates={templates} onSelect={vi.fn()} />);
  fireEvent.input(screen.getByLabelText("Search templates"), { target: { value: "does-not-exist" } });
  screen.getByText(/no templates match/i);
});

test("no available prompts at all (not a search) shows its own message", () => {
  render(<PromptLibrary templates={[]} onSelect={vi.fn()} />);
  expect(screen.queryByText(/no templates match/i)).toBeNull();
  screen.getByText(/no templates available/i);
});

test("clicking the Run button calls onSelect with the right template", () => {
  const onSelect = vi.fn();
  render(<PromptLibrary templates={templates} onSelect={onSelect} />);
  fireEvent.click(screen.getByLabelText("Run Write description"));
  expect(onSelect).toHaveBeenCalledWith(templates[0]);
});

test("clicking the card's title/description (not the play button) does NOT run the template", () => {
  const onSelect = vi.fn();
  render(<PromptLibrary templates={templates} onSelect={onSelect} />);
  fireEvent.click(screen.getByText("Write description"));
  expect(onSelect).not.toHaveBeenCalled();
});

test("List is the default view; the menu's View segment (Cards/List) toggles the is-compact class on the list", () => {
  render(<PromptLibrary templates={templates} onSelect={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  expect(screen.getByTestId("prompt-list").className).toContain("is-compact");
  expect(screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed")).toBe("true");

  fireEvent.click(screen.getByRole("button", { name: "Cards" }));
  expect(screen.getByTestId("prompt-list").className).not.toContain("is-compact");
  expect(screen.getByRole("button", { name: "Cards" }).getAttribute("aria-pressed")).toBe("true");

  fireEvent.click(screen.getByRole("button", { name: "List" }));
  expect(screen.getByTestId("prompt-list").className).toContain("is-compact");
});

test("a user who chose Cards keeps Cards (the choice is saved; only the default changed)", () => {
  const first = render(<PromptLibrary templates={templates} onSelect={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Cards" }));
  first.unmount();
  render(<PromptLibrary templates={templates} onSelect={vi.fn()} />);
  expect(screen.getByTestId("prompt-list").className).not.toContain("is-compact");
});

test("the compact header: Boardmate's mark and name, then the More actions menu", () => {
  render(<PromptLibrary templates={templates} onSelect={vi.fn()} />);
  const head = screen.getByText("Boardmate").closest(".fp-head") as HTMLElement;
  expect(head.querySelector(".bm-mark")?.getAttribute("aria-hidden")).toBe("true");
  within(head).getByRole("button", { name: "More actions" });
  // The search box is below the header, not in it.
  expect(within(head).queryByLabelText("Search templates")).toBeNull();
});

// --- The "More actions" menu: closing, sorting, favorites, persistence, manage, model ---

const three: PromptLibraryTemplate[] = [
  { id: "a", feature: "description", title: "Alfa", description: "d", provenance: "standard" },
  { id: "b", feature: "description", title: "Beta", description: "d", provenance: "standard" },
  { id: "c", feature: "description", title: "Gamma", description: "d", provenance: "standard" },
];
const titles = () => screen.getAllByTestId("prompt-list")[0]!.querySelectorAll(".fp-title");
const order = () => Array.from(titles()).map((e) => e.textContent);
const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "More actions" }));
const moreButton = () => screen.getByRole("button", { name: "More actions" });

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("a click outside closes the menu", () => {
  render(
    <div>
      <button type="button">outside</button>
      <PromptLibrary templates={three} onSelect={vi.fn()} />
    </div>,
  );
  openMenu();
  screen.getByText("View");
  fireEvent.mouseDown(screen.getByText("outside"));
  expect(screen.queryByText("View")).toBeNull();
});

test("a click in the menu doesn't close it (View toggle)", () => {
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  openMenu();
  fireEvent.mouseDown(screen.getByRole("button", { name: "List" }));
  fireEvent.click(screen.getByRole("button", { name: "List" }));
  screen.getByText("View");
  expect(screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed")).toBe("true");
});

test("the More actions button has aria-expanded and doesn't count as outside (opens and closes as a toggle)", () => {
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  const more = moreButton();
  expect(more.getAttribute("aria-expanded")).toBe("false");
  openMenu();
  expect(more.getAttribute("aria-expanded")).toBe("true");
  fireEvent.mouseDown(more);
  screen.getByText("View");
  fireEvent.click(more);
  expect(screen.queryByText("View")).toBeNull();
});

test("Esc closes the menu and focus goes to More actions", () => {
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  openMenu();
  screen.getByRole("button", { name: "List" }).focus();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  expect(screen.queryByText("View")).toBeNull();
  expect(document.activeElement).toBe(moreButton());
});

test("the window losing focus (click outside the iframe) closes the menu", () => {
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  openMenu();
  fireEvent.blur(window);
  expect(screen.queryByText("View")).toBeNull();
});

test("Sort is radio buttons (Default order/Recently used); unused go last", () => {
  vi.useFakeTimers();
  const onSelect = vi.fn();
  render(<PromptLibrary templates={three} onSelect={onSelect} />);
  expect(order()).toEqual(["Alfa", "Beta", "Gamma"]);

  vi.setSystemTime(1000);
  fireEvent.click(screen.getByLabelText("Run Gamma"));
  vi.setSystemTime(2000);
  fireEvent.click(screen.getByLabelText("Run Beta"));
  expect(onSelect).toHaveBeenCalledTimes(2);
  expect(order()).toEqual(["Alfa", "Beta", "Gamma"]); // the default order doesn't change with runs

  openMenu();
  screen.getByText("Sort");
  const std = screen.getByRole("radio", { name: "Default order" }) as HTMLInputElement;
  const rec = screen.getByRole("radio", { name: "Recently used" }) as HTMLInputElement;
  expect(std.checked).toBe(true);
  expect(rec.checked).toBe(false);
  fireEvent.click(rec);
  expect(order()).toEqual(["Beta", "Gamma", "Alfa"]);
  expect((screen.getByRole("radio", { name: "Recently used" }) as HTMLInputElement).checked).toBe(true);
  // The radio choice doesn't close the menu.
  screen.getByText("Sort");
  fireEvent.click(screen.getByRole("radio", { name: "Default order" }));
  expect(order()).toEqual(["Alfa", "Beta", "Gamma"]);
});

test("the star button has aria-pressed and the labels 'Add … to favorites' / 'Remove … from favorites'", () => {
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  const star = screen.getByRole("button", { name: "Add Beta to favorites" });
  expect(star.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(star);
  const on = screen.getByRole("button", { name: "Remove Beta from favorites" });
  expect(on.getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByRole("button", { name: "Add Beta to favorites" })).toBeNull();
});

test("the star button in the toolbar toggles Show favorites only (aria-pressed, is-on) and isn't in the menu", () => {
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Add Beta to favorites" }));
  const toggle = screen.getByRole("button", { name: "Show favorites only" });
  expect(toggle.closest(".prompt-toolbar")).toBeTruthy();
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(toggle);
  expect(order()).toEqual(["Beta"]);
  const on = screen.getByRole("button", { name: "Show favorites only" });
  expect(on.getAttribute("aria-pressed")).toBe("true");
  expect(on.className).toContain("is-on");
  openMenu();
  expect(screen.getByText("View").closest(".more-menu")?.textContent).not.toContain("favorites");
  fireEvent.click(on);
  // All templates again; the list view puts the favorite in its own group at the top.
  expect(order()).toEqual(["Beta", "Alfa", "Gamma"]);
});

test("Show favorites only without any favorites shows an empty state", () => {
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Show favorites only" }));
  screen.getByText("No favorites yet — star a card.");
});

test("favorites, recently used, sort and view are saved in localStorage and read on mount", () => {
  vi.useFakeTimers();
  vi.setSystemTime(5000);
  const first = render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Add Gamma to favorites" }));
  fireEvent.click(screen.getByLabelText("Run Gamma"));
  openMenu();
  fireEvent.click(screen.getByRole("radio", { name: "Recently used" }));
  fireEvent.click(screen.getByRole("button", { name: "List" }));
  first.unmount();

  const keys = Object.keys(localStorage);
  expect(keys.length).toBeGreaterThan(0);
  for (const k of keys) expect(k.startsWith("dt.prompts.")).toBe(true);
  // Only IDs and timestamps — never titles or descriptions.
  const dump = JSON.stringify(Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)])));
  expect(dump).not.toContain("Gamma");
  expect(dump).not.toContain("description");

  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  expect(order()).toEqual(["Gamma", "Alfa", "Beta"]);
  expect(screen.getByRole("button", { name: "Remove Gamma from favorites" })).toBeTruthy();
  expect(screen.getByTestId("prompt-list").className).toContain("is-compact");
});

test("broken storage (setItem throws) doesn't crash and the panel works in memory", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Add Beta to favorites" }));
  screen.getByRole("button", { name: "Remove Beta from favorites" });
  fireEvent.click(screen.getByLabelText("Run Alfa"));
  openMenu();
  fireEvent.click(screen.getByRole("radio", { name: "Recently used" }));
  fireEvent.click(screen.getByRole("button", { name: "List" }));
  // The list: the favorite Beta in its own group at the top, then recently used (Alfa) first.
  expect(order()).toEqual(["Beta", "Alfa", "Gamma"]);
});

test("broken storage (getItem throws) gives the default state", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  expect(order()).toEqual(["Alfa", "Beta", "Gamma"]);
});

test("junk values in storage give the default state", () => {
  localStorage.setItem("dt.prompts.favorites", "{not json");
  localStorage.setItem("dt.prompts.recent", JSON.stringify([1, 2]));
  localStorage.setItem("dt.prompts.sort", "weird");
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  expect(order()).toEqual(["Alfa", "Beta", "Gamma"]);
  screen.getByRole("button", { name: "Add Alfa to favorites" });
});

test("missing localStorage (the access throws) doesn't crash", () => {
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new Error("SecurityError");
  });
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Add Alfa to favorites" }));
  screen.getByRole("button", { name: "Remove Alfa from favorites" });
});

test("Manage templates is a link with an external icon that opens in a new tab when manageUrl exists", () => {
  const url = "https://ado/tfs/Proj%20X/_settings/Hardyson.boardmate.settings-hub";
  render(<PromptLibrary templates={three} onSelect={vi.fn()} manageUrl={url} />);
  openMenu();
  const link = screen.getByRole("link", { name: /^Manage templates/ });
  expect(link.getAttribute("href")).toBe(url);
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  expect(link.textContent).toContain("opens in a new tab");
  const icons = link.querySelectorAll("svg");
  expect(icons.length).toBe(2);
  for (const svg of icons) expect(svg.getAttribute("aria-hidden")).toBe("true");
});

test("Manage templates is hidden when manageUrl is missing", () => {
  render(<PromptLibrary templates={three} onSelect={vi.fn()} />);
  openMenu();
  expect(screen.queryByText(/Manage templates/)).toBeNull();
});

// --- "Cards" (A) and "List" (C) views, icon per field ---

const fields: PromptLibraryTemplate[] = [
  { id: "d", feature: "description", title: "Describe", description: "About description", provenance: "standard" },
  { id: "a", feature: "acceptance", title: "Criteria", description: "About AC", provenance: "project" },
  { id: "t", feature: "description", refName: "System.Title", title: "Heading", description: "About title", provenance: "org" },
  { id: "r", feature: "repro", title: "Steps", description: "About repro", provenance: "standard" },
  { id: "o", feature: "summary", refName: "Custom.Notes", title: "Other", description: "About other", provenance: "standard" },
];
const cardOf = (title: string) => screen.getByText(title).closest(".fp-card, .fp-row") as HTMLElement;

test("the icon follows the field: Description, Acceptance criteria, Title, Repro steps and other fields (Cards)", () => {
  localStorage.setItem("dt.prompts.view", "standard");
  render(<PromptLibrary templates={fields} onSelect={vi.fn()} />);
  const kind = (title: string) => cardOf(title).querySelector(".fp-icon")?.getAttribute("data-kind");
  expect(kind("Describe")).toBe("desc");
  expect(kind("Criteria")).toBe("ac");
  expect(kind("Heading")).toBe("title");
  expect(kind("Steps")).toBe("repro");
  expect(kind("Other")).toBe("other");
  for (const icon of document.querySelectorAll(".fp-icon")) expect(icon.getAttribute("aria-hidden")).toBe("true");
});

test("Cards: bold title with star, muted description, pills for field and origin, round Run button — no feature tag", () => {
  localStorage.setItem("dt.prompts.view", "standard");
  render(<PromptLibrary templates={fields} onSelect={vi.fn()} />);
  const card = cardOf("Criteria");
  expect(card.className).toContain("fp-card");
  expect(card.querySelector(".fp-desc")?.textContent).toBe("About AC");
  expect(card.querySelector(".fp-top .btn-star")).toBeTruthy();
  const pills = Array.from(card.querySelectorAll(".fp-pill"));
  expect(pills.map((p) => p.textContent)).toEqual(["Acceptance criteria", "Project template"]);
  expect(pills[1]!.className).toContain("is-custom");
  expect(card.querySelector(".btn-play")?.getAttribute("aria-label")).toBe("Run Criteria");
  expect(document.querySelector(".tag")).toBeNull();
  // Standard has no blue tone; Organization template does.
  const std = Array.from(cardOf("Describe").querySelectorAll(".fp-pill"));
  expect(std.map((p) => p.textContent)).toEqual(["Description", "Standard"]);
  expect(std[1]!.className).not.toContain("is-custom");
  expect(cardOf("Heading").querySelectorAll(".fp-pill")[1]!.className).toContain("is-custom");
});

test("the field chip uses existing field labels, otherwise the feature name", () => {
  render(<PromptLibrary templates={fields} onSelect={vi.fn()} />);
  expect(cardOf("Heading").querySelector(".fp-chip")?.textContent).toBe("Title");
  expect(cardOf("Steps").querySelector(".fp-chip")?.textContent).toBe("Repro steps");
  expect(cardOf("Other").querySelector(".fp-chip")?.textContent).toBe("summary");
});

test("List: one row per template with its name, a field chip, star and Run; the description as tooltip", () => {
  render(<PromptLibrary templates={fields} onSelect={vi.fn()} />);
  const row = cardOf("Criteria");
  expect(row.className).toContain("fp-row");
  expect(row.getAttribute("title")).toBe("About AC");
  expect(row.querySelector(".fp-chip")?.textContent).toBe("Acceptance criteria");
  expect(row.textContent).not.toContain("Project template");
  expect(row.querySelector(".fp-desc")).toBeNull();
  expect(row.querySelector(".btn-star")).toBeTruthy();
  expect(row.querySelector(".btn-play")?.getAttribute("aria-label")).toBe("Run Criteria");
});

test("List: favorites in their own group at the top with the headings Favorites and All templates", () => {
  localStorage.setItem("dt.prompts.view", "compact");
  localStorage.setItem("dt.prompts.favorites", JSON.stringify(["r"]));
  render(<PromptLibrary templates={fields} onSelect={vi.fn()} />);
  const headings = screen.getAllByRole("heading").map((h) => h.textContent);
  expect(headings).toEqual(["Favorites", "All templates"]);
  expect(order()).toEqual(["Steps", "Describe", "Criteria", "Heading", "Other"]);
  const favGroup = screen.getByText("Favorites").nextElementSibling as HTMLElement;
  expect(favGroup.textContent).toContain("Steps");
  expect(favGroup.textContent).not.toContain("Describe");
});

test("List without favorites shows no group headings", () => {
  localStorage.setItem("dt.prompts.view", "compact");
  render(<PromptLibrary templates={fields} onSelect={vi.fn()} />);
  expect(screen.queryByRole("heading")).toBeNull();
  expect(order()).toEqual(["Describe", "Criteria", "Heading", "Steps", "Other"]);
});

test("the toolbar and header: search box with magnifier, star button and More actions have names and hidden icons", () => {
  render(<PromptLibrary templates={fields} onSelect={vi.fn()} />);
  const bar = screen.getByLabelText("Search templates").closest(".prompt-toolbar") as HTMLElement;
  expect(bar.querySelector(".fp-search svg")?.getAttribute("aria-hidden")).toBe("true");
  const star = within(bar).getByRole("button", { name: "Show favorites only" });
  expect(star.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  const more = screen.getByRole("button", { name: "More actions" });
  expect(more.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
});

// --- Insights: the pill in the header and the row in the More actions menu ---
test("Insights: the row is at the top of the menu with detail text; a click opens and closes the menu", () => {
  const onOpen = vi.fn();
  render(<PromptLibrary templates={templates} onSelect={vi.fn()} manageUrl="https://x" insights={{ detail: "3 things to fix · spec health 62", count: 3, onOpen }} />);
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  const row = within(document.querySelector(".more-menu") as HTMLElement).getByRole("button", { name: /Insights/ });
  // The wand, the label and "N to fix" on the right (neutral row); the full row for screen readers.
  expect(row.querySelector(".ic-wand")?.getAttribute("aria-hidden")).toBe("true");
  expect(within(row).getByText("3 to fix").getAttribute("aria-hidden")).toBe("true");
  expect(row.querySelector(".sr-only")?.textContent).toBe("3 things to fix · spec health 62");
  expect(row.compareDocumentPosition(screen.getByText("Manage templates")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(row);
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(document.querySelector(".more-menu")).toBeNull();
});

test("Insights with findings: an 'Insights · N to fix' pill in the header opens Insights; the More actions button has no badge", () => {
  const onOpen = vi.fn();
  render(<PromptLibrary templates={templates} onSelect={vi.fn()} insights={{ detail: "3 things to fix · spec health 62", count: 3, onOpen }} />);
  const pill = screen.getByRole("button", { name: "Insights · 3 to fix, 3 things to fix · spec health 62" });
  expect(pill.closest(".fp-head")).toBeTruthy();
  fireEvent.click(pill);
  expect(onOpen).toHaveBeenCalledTimes(1);
  const more = screen.getByRole("button", { name: "More actions" });
  expect(more.querySelector(".fp-badge")).toBeNull();
});

test("Insights: the pill is greyed out (not hidden) when Insights is off", () => {
  const onOpen = vi.fn();
  render(<PromptLibrary templates={templates} onSelect={vi.fn()} insightsDisabled insights={{ detail: "2 things to fix", count: 2, onOpen }} />);
  const pill = screen.getByRole("button", { name: /^Insights · 2 to fix/ }) as HTMLButtonElement;
  expect(pill.disabled).toBe(true);
});

test("Insights: no count, no pill; no prop, no row", () => {
  const { unmount } = render(<PromptLibrary templates={templates} onSelect={vi.fn()} insights={{ detail: "Analyze work item", count: null, onOpen: vi.fn() }} />);
  expect(document.querySelector(".fp-insights")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  screen.getByText("Analyze work item");
  unmount();
  render(<PromptLibrary templates={templates} onSelect={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  expect(screen.queryByRole("button", { name: /Insights/ })).toBeNull();
});

test("Send feedback at the end of the More menu closes the menu and calls onFeedback; hidden without it", () => {
  const onFeedback = vi.fn();
  const { unmount } = render(<PromptLibrary templates={templates} onSelect={vi.fn()} onFeedback={onFeedback} />);
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Send feedback" }));
  expect(onFeedback).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "Send feedback" })).toBeNull();
  unmount();
  render(<PromptLibrary templates={templates} onSelect={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  expect(screen.queryByRole("button", { name: "Send feedback" })).toBeNull();
});
