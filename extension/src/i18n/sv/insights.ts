// The Swedish strings for the insights entry: one file for every en-*.ts in its build (a bundle test checks).
// Loaded as one lazy chunk, only when the organization's language is Swedish. Each file adds its strings to
// globalThis.__bmStrings when it runs; none exports anything (i18n/language.ts says why).
import "../sv-cards";
import "../sv-chat-lazy";
import "../sv-chat";
import "../sv-childgen";
import "../sv-code";
import "../sv-connection-test";
import "../sv-connection";
import "../sv-custom";
import "../sv-engine";
import "../sv-field-names";
import "../sv-host";
import "../sv-insights-panel";
import "../sv-item";
import "../sv-lazy-panel";
import "../sv-load";
import "../sv-local-gates";
import "../sv-node";
import "../sv-picker";
import "../sv-plan";
import "../sv-project-off";
import "../sv-reach";
import "../sv";
