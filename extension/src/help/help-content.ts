// What the Help view shows: static content, so the view needs no AI or network. docs-links.test.ts checks every link against site/.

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

export const HELP_SECTIONS: HelpSection[] = [
  {
    id: "hub",
    title: "In this hub",
    how: "Boards › Boardmate",
    rows: [
      {
        title: "Chat",
        description: "Ask about the project and its work items, and approve the changes it suggests.",
        keywords: "question",
        view: "chat",
      },
      {
        title: "Project context",
        description: "Rules and facts the assistant follows in this project.",
        keywords: "instructions",
        view: "context",
      },
    ],
  },
  {
    id: "workitem",
    title: "On a work item",
    how: "Open any work item",
    rows: [
      {
        title: "Write fields with templates",
        description: "Run a template such as Write description, then choose whether to use it in the field.",
        where: "Boardmate panel",
        keywords: "prompts acceptance criteria",
        href: `${SITE}/docs/guides/field-panel/`,
      },
      {
        title: "Insights",
        description: "Spec health, decisions and open questions.",
        where: "Boardmate panel › … More options",
        keywords: "quality",
        href: `${SITE}/docs/guides/insights/`,
      },
      {
        title: "Break down",
        description: "Suggest child work items, such as tasks under a user story.",
        where: "Break down work item tab",
        keywords: "children generate",
        href: `${SITE}/docs/guides/break-down/`,
      },
      {
        title: "Test steps",
        description: "Write real test steps into a test case's Steps field.",
        where: "Boardmate panel › Write test steps",
        href: `${SITE}/docs/guides/test-steps/`,
      },
    ],
  },
  {
    id: "boards",
    title: "On boards and backlogs",
    how: "The … menu on a card or row",
    note: "Insights, Break down and Test steps are in the same menu.",
    rows: [
      {
        title: "Ask Boardmate",
        description:
          "Chat with the selected work items as context. Select several rows in a backlog or query to ask about up to 20 at once.",
        where: "… › Ask Boardmate",
        keywords: "sidebar",
        href: `${SITE}/docs/guides/menus-and-sidebar/`,
      },
    ],
  },
];

export const STUCK_LINKS: HelpLink[] = [
  { title: "\"Set up your AI provider\"", href: `${COMMON_ISSUES}#set-up-your-ai-provider` },
  { title: "The AI service doesn't respond", href: `${COMMON_ISSUES}#the-ai-service-doesnt-respond` },
  { title: "I can't find the menu items", href: `${COMMON_ISSUES}#i-cant-find-the-boardmate-menu-items` },
  { title: "Changes don't show on the board", href: `${COMMON_ISSUES}#changes-dont-show-on-the-board` },
  { title: "All common issues", href: COMMON_ISSUES },
];

export const DOC_LINKS: HelpLink[] = [
  { title: "Getting started", href: `${SITE}/get-started/` },
  { title: "Frequently asked questions", href: `${SITE}/docs/troubleshooting/faq/` },
  { title: "Data and permissions", href: `${SITE}/docs/security/data-and-permissions/` },
];
