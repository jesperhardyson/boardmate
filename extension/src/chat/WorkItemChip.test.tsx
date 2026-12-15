import { test, expect } from "vitest";
import { render, screen } from "@testing-library/preact";
import { WorkItemChip, chipKindForType } from "./WorkItemChip";

const item = { id: 7, title: "Sign-in crashes", type: "Bug", state: "Active" };

test("the chip shows #id and title", () => {
  render(<WorkItemChip item={item} />);
  expect(screen.getByText("#7")).toBeTruthy();
  expect(screen.getByText("Sign-in crashes")).toBeTruthy();
});

test("type and state are in the title attribute", () => {
  const { container } = render(<WorkItemChip item={item} />);
  const title = container.firstElementChild!.getAttribute("title")!;
  expect(title).toContain("Bug");
  expect(title).toContain("Active");
  expect(title).toContain("Sign-in crashes");
});

test("with href the chip becomes a link in a new tab", () => {
  const { container } = render(<WorkItemChip item={item} href="https://x/7" />);
  const el = container.firstElementChild!;
  expect(el.tagName).toBe("A");
  expect(el.getAttribute("href")).toBe("https://x/7");
  expect(el.getAttribute("target")).toBe("_blank");
  expect(el.getAttribute("rel")).toContain("noopener");
});

test("without href the chip is a span", () => {
  const { container } = render(<WorkItemChip item={item} />);
  expect(container.firstElementChild!.tagName).toBe("SPAN");
});

test("the title renders as text, never as HTML", () => {
  const { container } = render(<WorkItemChip item={{ ...item, title: "<b>x</b>" }} />);
  expect(container.querySelector("b")).toBeNull();
  expect(screen.getByText("<b>x</b>")).toBeTruthy();
});

test("the type maps to a fixed color type, an unknown type is neutral", () => {
  expect(chipKindForType("Bug")).toBe("bug");
  expect(chipKindForType("User Story")).toBe("story");
  expect(chipKindForType("Product Backlog Item")).toBe("story");
  expect(chipKindForType("Task")).toBe("task");
  expect(chipKindForType("Feature")).toBe("feature");
  expect(chipKindForType("Epic")).toBe("epic");
  expect(chipKindForType("Issue")).toBe("neutral");
});

test("the link chip's accessible name has separators: id, title, type, state", () => {
  render(<WorkItemChip item={{ ...item, title: "Sign-in" }} href="https://x/7" />);
  const link = screen.getByRole("link", { name: /#7.*Sign-in/ });
  expect(link.getAttribute("aria-label")).toBe("#7 Sign-in, Bug, Active");
});

// ADO appearance: type icon, type color and state dot

const look = {
  name: "Bug",
  color: "#cc293d",
  iconDataUri: "data:image/svg+xml;base64,PHN2Zy8+",
  states: { Active: "#007acc" },
};

test("a chip with an ADO icon shows <img> with a data URI before #id, decorative", () => {
  const { container } = render(<WorkItemChip item={item} appearance={look} />);
  const img = container.querySelector("img")!;
  expect(img.getAttribute("src")).toBe(look.iconDataUri);
  expect(img.getAttribute("alt")).toBe("");
  expect(img.getAttribute("width")).toBe("14");
  expect(img.getAttribute("height")).toBe("14");
  const id = container.querySelector(".wi-chip-id")!;
  expect(img.compareDocumentPosition(id) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("an icon that isn't an SVG data URI is ignored", () => {
  for (const src of [
    "https://evil.example/x.svg",
    "data:image/png;base64,AAAA",
    "javascript:alert(1)",
    "data:image/svg+xml,<svg onload=alert(1)>",
  ]) {
    const { container, unmount } = render(<WorkItemChip item={item} appearance={{ ...look, iconDataUri: src }} />);
    expect(container.querySelector("img")).toBeNull();
    unmount();
  }
});

test("a state dot in the state color before the state text", () => {
  const { container } = render(<WorkItemChip item={item} appearance={look} />);
  const dot = container.querySelector(".wi-chip-dot") as HTMLElement;
  expect(dot).toBeTruthy();
  expect(dot.getAttribute("aria-hidden")).toBe("true");
  expect(dot.getAttribute("style")).toContain("#007acc");
  const meta = container.querySelector(".wi-chip-meta")!;
  expect(meta.textContent).toBe("Active");
  expect(dot.compareDocumentPosition(meta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("an invalid state color or unknown state gives no dot", () => {
  const bad = render(<WorkItemChip item={item} appearance={{ ...look, states: { Active: "red;background:url(x)" } }} />);
  expect(bad.container.querySelector(".wi-chip-dot")).toBeNull();
  bad.unmount();
  const unknown = render(<WorkItemChip item={item} appearance={{ ...look, states: {} }} />);
  expect(unknown.container.querySelector(".wi-chip-dot")).toBeNull();
});

test("without an icon the border gets ADO's type color when it's valid", () => {
  const { container } = render(<WorkItemChip item={item} appearance={{ ...look, iconDataUri: null }} />);
  const chip = container.firstElementChild as HTMLElement;
  expect(chip.getAttribute("style")).toContain("#cc293d");
  expect(chip.className).toContain("wi-chip-bug");
});

test("invalid type color → fallback from the fixed table, no inline color", () => {
  const { container } = render(
    <WorkItemChip item={item} appearance={{ ...look, iconDataUri: null, color: "red;x:y" }} />,
  );
  const chip = container.firstElementChild as HTMLElement;
  expect(chip.getAttribute("style") ?? "").not.toContain("red");
  expect(chip.className).toContain("wi-chip-bug");
});

test("with an icon the chip gets the wi-chip-icon class (no type-colored border)", () => {
  const { container } = render(<WorkItemChip item={item} appearance={look} />);
  expect(container.firstElementChild!.className).toContain("wi-chip-icon");
});

test("without appearance the chip looks as before", () => {
  const { container } = render(<WorkItemChip item={item} />);
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector(".wi-chip-dot")).toBeNull();
  expect(container.firstElementChild!.getAttribute("style")).toBeNull();
});

test("appearance without states (null or missing) doesn't crash and gives no dot", () => {
  for (const states of [null, undefined]) {
    const appearance = { ...look, states } as unknown as typeof look;
    const { container, unmount } = render(<WorkItemChip item={item} appearance={appearance} />);
    expect(container.querySelector(".wi-chip-dot")).toBeNull();
    expect(container.querySelector(".wi-chip-title")?.textContent).toBe(item.title);
    unmount();
  }
});
