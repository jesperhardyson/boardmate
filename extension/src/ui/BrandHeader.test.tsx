import { test, expect } from "vitest";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/preact";
import { BrandHeader } from "./BrandHeader";
import { brandMark } from "./brand";

// jsdom gives no file: URL in import.meta.url; vitest runs from the repo root.
const extensionRoot = resolve("extension") + "/";

test("BrandHeader: the Boardmate heading with badge, subtitle and the logo", () => {
  const { container } = render(<BrandHeader subtitle="Settings" badge="Organization" />);
  screen.getByRole("heading", { level: 1, name: /Boardmate\s*Organization/ });
  screen.getByText("Settings");
  const img = container.querySelector("img.dt-avatar");
  // The mark is inline (data URI), in the light variant on a light page.
  expect(img?.getAttribute("src")).toBe(brandMark(false));
});

test("BrandHeader: the dark mark under a dark ADO theme", () => {
  document.body.style.background = "rgb(30, 30, 30)";
  try {
    const { container } = render(<BrandHeader subtitle="Settings" />);
    expect(container.querySelector("img.dt-avatar")?.getAttribute("src")).toBe(brandMark(true));
  } finally {
    document.body.style.background = "";
  }
});

test("the old mascot's images are gone"
, () => {
  // screenshots/ holds the Marketplace listing's pictures (overview.md), not mascot art.
  const left = readdirSync(extensionRoot + "images").filter((f) => f !== "screenshots" && !f.startsWith("boardmate-") && !/^(extension|menu)-icon/.test(f));
  expect(left).toEqual([]);
});
