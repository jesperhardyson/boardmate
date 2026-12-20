// The Swedish strings for the collection entry: one file for every en-*.ts in its build (a bundle test checks).
// Loaded as one lazy chunk, only when the organization's language is Swedish. Each file adds its strings to
// globalThis.__bmStrings when it runs; none exports anything (i18n/language.ts says why).
import "../sv-chat-lazy";
import "../sv-chat";
import "../sv-connection-test";
import "../sv-connection";
import "../sv-engine";
import "../sv-field-names";
import "../sv-host";
import "../sv-lazy-panel";
import "../sv-org-setup";
import "../sv-org";
import "../sv-settings";
import "../sv-standard-templates";
import "../sv-templates-panel";
import "../sv-templates";
import "../sv-ui";
import "../sv";
