// Errors from host.ts (form and Extension Data). One constant per string, so that
// each entry only carries the strings it actually uses (constants are tree-shaken).
import { tr } from "./en";

export const WRITE_REFUSED = "Couldn't update the {field} field – it's read-only or the value wasn't accepted.";
export const SETTINGS_CONFLICT = "The settings were changed by someone else – reload the page.";
export const SETTINGS_READ_FAILED = "Couldn't read the settings: {error}";
export const SETTINGS_WRITE_FAILED = "Couldn't save the settings: {error}";
export const TEMPLATE_CONFLICT = "This template was changed by someone else – close it and open it again to see the latest version.";
/** The test steps panel's title (host-panel.ts). */
export const TEST_STEPS_TITLE = "Test steps";
/** The test questions dialog's title (host.ts). */
export const QUESTIONS_TITLE = "Test questions";
export const TEMPLATE_SAVE_FAILED = "Couldn't save the template: {error}";

// Read through these: the constant is the English text, the function the page's language.
const host = (name: string, en: string): string => tr("host", name) ?? en;
export const writeRefused = (): string => host("WRITE_REFUSED", WRITE_REFUSED);
export const settingsConflict = (): string => host("SETTINGS_CONFLICT", SETTINGS_CONFLICT);
export const settingsReadFailed = (): string => host("SETTINGS_READ_FAILED", SETTINGS_READ_FAILED);
export const settingsWriteFailed = (): string => host("SETTINGS_WRITE_FAILED", SETTINGS_WRITE_FAILED);
export const templateConflict = (): string => host("TEMPLATE_CONFLICT", TEMPLATE_CONFLICT);
export const testStepsTitle = (): string => host("TEST_STEPS_TITLE", TEST_STEPS_TITLE);
export const questionsTitle = (): string => host("QUESTIONS_TITLE", QUESTIONS_TITLE);
export const templateSaveFailed = (): string => host("TEMPLATE_SAVE_FAILED", TEMPLATE_SAVE_FAILED);
