import { extensionDataManager } from "./host";
import type { TemplateStore } from "./prompts/template-store";

/**
 * The template store as a lazy module: the hub only needs the templates for the usage view's titles, and the project
 * settings load them after the page shows (the startup scripts' budget). Pages that need the templates right at start
 * use host-templates.ts. Not in host.ts: every entry bundles host.ts, and its dynamic import gave each of them the
 * template store as a chunk of its own, unused (the sidebar's lazy-inclusive budget).
 */
export async function getTemplateStore(): Promise<TemplateStore> {
  const { createTemplateStore } = await import("./prompts/template-store");
  return createTemplateStore(await extensionDataManager());
}
