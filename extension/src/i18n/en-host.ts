// Errors from host.ts (form and Extension Data). One constant per string, so that
// each entry only carries the strings it actually uses (constants are tree-shaken).

export const WRITE_REFUSED = "Couldn't update the {field} field – it's read-only or the value wasn't accepted.";
export const SETTINGS_CONFLICT = "The settings were changed by someone else – reload the page.";
export const SETTINGS_READ_FAILED = "Couldn't read the settings: {error}";
export const SETTINGS_WRITE_FAILED = "Couldn't save the settings: {error}";
export const TEMPLATE_CONFLICT = "This template was changed by someone else – close it and open it again to see the latest version.";
export const TEMPLATE_SAVE_FAILED = "Couldn't save the template: {error}";
