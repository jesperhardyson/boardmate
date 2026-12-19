// The Swedish strings for the hub entry: one file for every en-*.ts in its build (a bundle test checks).
// Loaded as one lazy chunk, only when the organization's language is Swedish. Each file adds its strings to
// globalThis.__bmStrings when it runs; none exports anything (i18n/language.ts says why).
import "../sv-ask";
import "../sv-cards";
import "../sv-chat-lazy";
import "../sv-chat";
import "../sv-code";
import "../sv-connection-test";
import "../sv-connection";
import "../sv-context";
import "../sv-custom";
import "../sv-engine";
import "../sv-field-names";
import "../sv-help";
import "../sv-host";
import "../sv-hub";
import "../sv-item";
import "../sv-node";
import "../sv-picker";
import "../sv-plan";
import "../sv-project-off";
import "../sv-reach";
import "../sv-ui";
import "../sv";
