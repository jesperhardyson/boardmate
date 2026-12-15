import { extensionDataManager } from "./host";
import { createTemplateStore, type TemplateStore } from "./prompts/template-store";

/**
 * The template store, loaded statically: for pages that need the templates right at start
 * (the form's field panel, the settings pages). The hub uses the lazy
 * `getTemplateStore` in host-template-store.ts.
 */
export async function getTemplateStore(): Promise<TemplateStore> {
  return createTemplateStore(await extensionDataManager());
}
