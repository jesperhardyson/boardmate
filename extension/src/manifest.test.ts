// @vitest-environment node
import { test, expect } from "vitest";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import manifest from "../vss-extension.json";

const extensionRoot = fileURLToPath(new URL("..", import.meta.url));

test("the manifest declares the required scopes", () => {
  expect(manifest.scopes).toContain("vso.work_write");
  expect(manifest.scopes).toContain("vso.extension.data_write");
});

test("the manifest declares its scopes, including build and test plans, and not vso.work_full or vso.release", () => {
  expect([...manifest.scopes].sort()).toEqual(
    [
      "vso.work_write",
      "vso.extension.data_write",
      // Wiki pages from the chat (propose_wiki_page): write includes read.
      "vso.wiki_write",
      "vso.code",
      "vso.project",
      "vso.identity",
      "vso.build",
      // Test plans in the chat (list plans/suites/cases, add test cases to a suite, create a suite).
      "vso.test_write",
      // Sprint history and flow in the chat (Analytics OData).
      "vso.analytics",
    ].sort(),
  );
  expect(manifest.scopes).not.toContain("vso.work_full");
  expect(manifest.scopes).not.toContain("vso.release");
});

test("the manifest has contributions for the form, hub and settings", () => {
  const ids: string[] = manifest.contributions.map((c: { id: string }) => c.id);
  expect(ids).toContain("work-item-form-group");
  expect(ids).toContain("boards-hub");
  expect(ids).toContain("settings-hub");
});

test("the manifest points to an icon that exists and is packaged", () => {
  expect(existsSync(extensionRoot + manifest.icons.default)).toBe(true);
  const paths: string[] = manifest.files.map((f: { path: string }) => f.path);
  expect(paths).toContain("images");
});

/** Every "images/..." string anywhere in the manifest (icon, menu icons per theme). */
function imagePaths(node: unknown): string[] {
  if (typeof node === "string") return node.startsWith("images/") ? [node] : [];
  if (node && typeof node === "object") return Object.values(node).flatMap(imagePaths);
  return [];
}

test("every image path in the manifest exists", () => {
  const images = imagePaths(manifest);
  expect(images).toContain("images/menu-icon-dark.png");
  for (const p of images) expect(existsSync(extensionRoot + p), p).toBe(true);
});

test("every PNG in images/ is used by the manifest, and the menu icons have their @2x", () => {
  const used = new Set(imagePaths(manifest));
  const pngs = readdirSync(extensionRoot + "images").filter((f) => f.endsWith(".png"));
  for (const f of pngs) {
    const base = "images/" + f.replace("@2x", "");
    expect(used.has(base), f).toBe(true);
  }
  for (const p of used) {
    if (p.includes("menu-icon")) expect(existsSync(extensionRoot + p.replace(".png", "@2x.png")), p).toBe(true);
  }
});

test("the packaged folders hold no SVG (the Marketplace rejects SVG files in a VSIX)", () => {
  const svgs = (dir: string): string[] =>
    readdirSync(extensionRoot + dir, { withFileTypes: true, recursive: true })
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".svg"))
      .map((e) => e.name);
  for (const f of manifest.files as { path: string }[]) {
    if (existsSync(extensionRoot + f.path)) expect(svgs(f.path), f.path).toEqual([]);
  }
});

test("the generator's work item tab is called 'Break down work item' (same as the page heading)", async () => {
  const tab = manifest.contributions.find((c: { id: string }) => c.id === "work-item-child-generator") as
    | { properties: { name: string } }
    | undefined;
  expect(tab?.properties.name).toBe("Break down work item");
  const { t } = await import("./i18n/en-childgen");
  expect(t("childgen.title")).toBe(tab?.properties.name);
});

test("the test questions export view is a dialog (external content) with its own entry", async () => {
  const c = manifest.contributions.find((x: { id: string }) => x.id === "questions-dialog") as
    | { type: string; properties: { uri: string } }
    | undefined;
  expect(c?.type).toBe("ms.vss-web.external-content");
  expect(c?.properties.uri).toBe("dist/testquestions/index.html");
  const { readFileSync } = await import("node:fs");
  expect(readFileSync(extensionRoot + "build-config.mjs", "utf8")).toMatch(/ENTRIES = \[[^\]]*"testquestions"/);
});

test("the field suggestion's result dialog is a dialog (external content) with its own entry", async () => {
  const c = manifest.contributions.find((x: { id: string }) => x.id === "field-result-dialog") as
    | { type: string; properties: { uri: string } }
    | undefined;
  expect(c?.type).toBe("ms.vss-web.external-content");
  expect(c?.properties.uri).toBe("dist/fieldresult/index.html");
  const { readFileSync } = await import("node:fs");
  expect(readFileSync(extensionRoot + "build-config.mjs", "utf8")).toMatch(/ENTRIES = \[[^\]]*"fieldresult"/);
});

test("the test steps dialog is a dialog (external content) with its own entry", async () => {
  const c = manifest.contributions.find((x: { id: string }) => x.id === "test-steps-dialog") as
    | { type: string; properties: { uri: string } }
    | undefined;
  expect(c?.type).toBe("ms.vss-web.external-content");
  expect(c?.properties.uri).toBe("dist/teststeps/index.html");
  const { readFileSync } = await import("node:fs");
  expect(readFileSync(extensionRoot + "build-config.mjs", "utf8")).toMatch(/ENTRIES = \[[^\]]*"teststeps"/);
});

test("the manifest: Boardmate from publisher Hardyson, in the brand color", () => {
  expect(manifest.id).toBe("boardmate");
  expect(manifest.publisher).toBe("Hardyson");
  expect(manifest.name).toBe("Boardmate for Azure DevOps");
  expect(manifest.description).toBe(
    "Your AI teammate in Azure Boards: better work items, smarter breakdowns and answers from your docs.",
  );
  expect(manifest.branding.color.toLowerCase()).toBe("#0f5e5a");
  for (const id of ["work-item-form-group", "boards-hub", "settings-hub", "collection-settings-hub"]) {
    const c = manifest.contributions.find((x: { id: string }) => x.id === id) as { properties: { name: string } };
    expect(c.properties.name, id).toBe("Boardmate");
  }
});

test("the overrides: the dev and prod packages have their own IDs under Hardyson", async () => {
  const dev = (await import("../overrides.dev.json")).default;
  const prod = (await import("../overrides.prod.json")).default;
  expect(dev).toMatchObject({ id: "boardmate-preview", name: "Boardmate (dev)", publisher: "Hardyson" });
  expect(prod).toMatchObject({ id: "boardmate", name: "Boardmate for Azure DevOps", publisher: "Hardyson" });
});

// ADO's Boards menus didn't render the action provider's dynamic submenu (checked live 2026-10-27, 0.1.113), so the
// menu is three static actions — the kind every Boards menu shows — each opening the sidebar on its tab.
const MENU_ACTIONS = [
  ["work-item-ask", "Ask Boardmate", "boardmate-ask"],
  ["work-item-insights", "Boardmate Insights", "boardmate-insights"],
  ["work-item-breakdown", "Boardmate: Break down", "boardmate-breakdown"],
  // A static action on every type: ADO's Boards menus render neither an action provider's submenu (2026-10-27) nor a
  // flat provider item (checked live 2026-10-28). The dialog tells a non-test case itself.
  ["work-item-test-steps", "Boardmate: Test steps", "boardmate-test-steps"],
] as const;

test("the Boardmate menu items (M1, T1–T2): four static actions on the work item context menus and the form's toolbar menu", async () => {
  type Action = { type: string; targets: string[]; properties: { text: string; icon: unknown; uri: string; registeredObjectId: string; groupId?: string } };
  const { readFileSync } = await import("node:fs");
  const entry = readFileSync(extensionRoot + "src/menu/index.tsx", "utf8");
  expect(manifest.contributions.find((x: { id: string }) => x.id === "work-item-menu")).toBeUndefined();
  for (const [id, text, objectId] of MENU_ACTIONS) {
    const c = manifest.contributions.find((x: { id: string }) => x.id === id) as Action | undefined;
    expect(c?.type, id).toBe("ms.vss-web.action");
    expect([...c!.targets].sort(), id).toEqual(
      ["ms.vss-work-web.backlog-item-menu", "ms.vss-work-web.work-item-context-menu", "ms.vss-work-web.work-item-toolbar-menu"].sort(),
    );
    expect(c?.properties.text, id).toBe(text);
    // Per theme: a single light icon is inverted by the host in the dark theme (teal turns pink).
    expect(c?.properties.icon, id).toEqual({ light: "images/menu-icon-light.png", dark: "images/menu-icon-dark.png" });
    expect(c?.properties.uri, id).toBe("dist/menu/index.html");
    expect(c?.properties.groupId, id).toBe("boardmate");
    expect(c?.properties.registeredObjectId, id).toBe(objectId);
    // The handler registers each action under the manifest's registeredObjectId (the same in dev and prod).
    expect(entry, id).toContain(`"${objectId}"`);
  }
  expect(readFileSync(extensionRoot + "build-config.mjs", "utf8")).toMatch(/ENTRIES = \[[^\]]*"menu"/);
});

test("the sidebar (M2) is the insights entry's panel, opened from the menu and the field panel", () => {
  const c = manifest.contributions.find((x: { id: string }) => x.id === "insights-dialog") as
    | { type: string; properties: { uri: string } }
    | undefined;
  expect(c?.type).toBe("ms.vss-web.external-content");
  expect(c?.properties.uri).toBe("dist/insights/index.html");
});

// Phase 6: the Marketplace listing. The overview and pricing page are packaged through `content`; the links point to
// the product site; the prod package carries the Preview flag (Boardmate is free).
const SITE = "https://boardmate.hardyson.se/";
type Listing = {
  content?: Record<string, { path: string }>;
  links?: Record<string, { uri: string }>;
  tags?: string[];
  categories?: string[];
  CustomerQnASupport?: { enablemarketplaceqna?: boolean };
};
const listing = manifest as unknown as Listing;

test("the extension installs on Azure DevOps Services and on Azure DevOps Server 2022 and newer", () => {
  // Server 2022 is version 19.0; "Microsoft.VisualStudio.Services" alone would also allow older Server versions.
  expect((manifest as unknown as { targets?: unknown }).targets).toEqual([
    { id: "Microsoft.VisualStudio.Services.Cloud" },
    { id: "Microsoft.TeamFoundation.Server", version: "[19.0,)" },
  ]);
});

test("the listing packages overview.md as its details page, and has no pricing page (Boardmate is free)", () => {
  expect(listing.content?.details?.path).toBe("overview.md");
  expect(listing.content?.pricing).toBeUndefined();
  for (const c of Object.values(listing.content ?? {})) expect(existsSync(extensionRoot + c.path), c.path).toBe(true);
});

test("every image in overview.md is a packaged PNG (no SVG, no remote images)", async () => {
  const { readFileSync } = await import("node:fs");
  for (const page of ["overview.md"]) {
    const md = readFileSync(extensionRoot + page, "utf8");
    for (const [, src] of md.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
      expect(src, page).toMatch(/^images\/.+\.png$/);
      expect(existsSync(extensionRoot + src), src).toBe(true);
    }
  }
});

test("the listing links to the product site and turns on Marketplace Q&A", () => {
  const links = listing.links ?? {};
  for (const key of ["getstarted", "learn", "license", "privacypolicy", "support"]) {
    expect(links[key]?.uri, key).toMatch(new RegExp("^" + SITE.replace(/[.]/g, "\\.")));
  }
  expect(links.privacypolicy?.uri).toBe(SITE + "legal/privacy");
  expect(links.license?.uri).toBe(SITE + "legal/terms");
  expect(listing.categories).toEqual(["Azure Boards"]);
  expect(listing.CustomerQnASupport?.enablemarketplaceqna).toBe(true);
});

test("the prod package is a free Preview: no Paid flag, no BYOL tag and no licensing", async () => {
  const dev = (await import("../overrides.dev.json")).default as Listing & { galleryFlags?: string[]; licensing?: unknown };
  const prod = (await import("../overrides.prod.json")).default as Listing & { galleryFlags?: string[]; licensing?: unknown };
  expect(prod.galleryFlags).toEqual(["Preview"]);
  expect(prod.tags).toBeUndefined();
  expect(prod.licensing).toBeUndefined();
  expect(dev.galleryFlags ?? []).not.toContain("Paid");
  expect(dev.tags).toBeUndefined();
  expect(dev.licensing).toBeUndefined();
  expect(listing.tags).not.toContain("__BYOLENFORCED");
});
