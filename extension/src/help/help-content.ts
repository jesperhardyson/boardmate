// What the Help view shows: static content, so the view needs no AI or network. docs-links.test.ts checks every link against site/.
import { t } from "../i18n/en-help";

export type HelpTargetView = "chat" | "context";

export interface HelpRow {
  title: string;
  description: string;
  /** Where the feature lives in Azure DevOps. */
  where?: string;
  /** Extra search words that aren't shown. */
  keywords?: string;
  /** A view in the hub (→), or a page that opens in a new tab (↗). */
  view?: HelpTargetView;
  href?: string;
}

export interface HelpSection {
  id: "hub" | "workitem" | "boards";
  title: string;
  /** How to get to the place. */
  how: string;
  rows: HelpRow[];
  note?: string;
}

export interface HelpLink {
  title: string;
  href: string;
}

const SITE = "https://boardmate.hardyson.se";
const COMMON_ISSUES = `${SITE}/docs/troubleshooting/common-issues/`;

export const DOCS_URL = `${SITE}/docs/`;
export const CHANGELOG_URL = `${SITE}/changelog/`;
export const SUPPORT_EMAIL = "support@hardyson.se";
/** The public source repository. */
export const SOURCE_CODE_URL = "https://github.com/jesperhardyson/boardmate" as string | undefined;

// The text is in i18n/en-help.ts (and its translations). This module is only in Help's lazy chunk, which loads after
// the page's language is set, so reading the strings once here is safe.
export const HELP_SECTIONS: HelpSection[] = [
  {
    id: "hub",
    title: t("help.hub.title"),
    how: t("help.hub.how"),
    rows: [
      { title: t("help.chat.title"), description: t("help.chat.description"), keywords: t("help.chat.keywords"), view: "chat" },
      {
        title: t("help.context.title"),
        description: t("help.context.description"),
        keywords: t("help.context.keywords"),
        view: "context",
      },
    ],
  },
  {
    id: "workitem",
    title: t("help.workitem.title"),
    how: t("help.workitem.how"),
    rows: [
      {
        title: t("help.fields.title"),
        description: t("help.fields.description"),
        where: t("help.fields.where"),
        keywords: t("help.fields.keywords"),
        href: `${SITE}/docs/guides/field-panel/`,
      },
      {
        title: t("help.insights.title"),
        description: t("help.insights.description"),
        where: t("help.insights.where"),
        keywords: t("help.insights.keywords"),
        href: `${SITE}/docs/guides/insights/`,
      },
      {
        title: t("help.breakdown.title"),
        description: t("help.breakdown.description"),
        where: t("help.breakdown.where"),
        keywords: t("help.breakdown.keywords"),
        href: `${SITE}/docs/guides/break-down/`,
      },
      {
        title: t("help.teststeps.title"),
        description: t("help.teststeps.description"),
        where: t("help.teststeps.where"),
        href: `${SITE}/docs/guides/test-steps/`,
      },
    ],
  },
  {
    id: "boards",
    title: t("help.boards.title"),
    how: t("help.boards.how"),
    note: t("help.boards.note"),
    rows: [
      {
        title: t("help.ask.title"),
        description: t("help.ask.description"),
        where: t("help.ask.where"),
        keywords: t("help.ask.keywords"),
        href: `${SITE}/docs/guides/menus-and-sidebar/`,
      },
    ],
  },
];

export const STUCK_LINKS: HelpLink[] = [
  { title: t("help.stuck.provider"), href: `${COMMON_ISSUES}#set-up-your-ai-provider` },
  { title: t("help.stuck.noResponse"), href: `${COMMON_ISSUES}#the-ai-service-doesnt-respond` },
  { title: t("help.stuck.menu"), href: `${COMMON_ISSUES}#i-cant-find-the-boardmate-menu-items` },
  { title: t("help.stuck.board"), href: `${COMMON_ISSUES}#changes-dont-show-on-the-board` },
  { title: t("help.stuck.all"), href: COMMON_ISSUES },
];

export const DOC_LINKS: HelpLink[] = [
  { title: t("help.docs.start"), href: `${SITE}/get-started/` },
  { title: t("help.docs.faq"), href: `${SITE}/docs/troubleshooting/faq/` },
  { title: t("help.docs.data"), href: `${SITE}/docs/security/data-and-permissions/` },
];
