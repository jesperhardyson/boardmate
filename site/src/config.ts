// The publisher's legal details and the site's fixed links, in one place. The terms, privacy policy, DPA page and
// footer all read from here; change a detail here and every page follows.

export const LEGAL = {
  /** The contracting party and data controller named in the terms and the privacy policy. */
  legalName: "Hardyson (Jesper Hardyson, sole proprietorship)",
  /** Short brand name of the publisher, as on the Marketplace. */
  publisher: "Hardyson",
  country: "Sweden",
  email: "support@hardyson.se",
  /** Swedish organization number. The legal pages show the line only when it is filled in. */
  orgNumber: "",
  /** Registered business address (one line). The legal pages show the line only when it is filled in. */
  address: "",
} as const;

export const LINKS = {
  marketplace: "https://marketplace.visualstudio.com/items?itemName=Hardyson.boardmate",
  publisherSite: "https://hardyson.se",
} as const;

/** The date shown on every legal page. */
export const LEGAL_UPDATED = "2026-12-14";

export const SITE = {
  name: "Boardmate for Azure DevOps",
  url: "https://boardmate.hardyson.se",
  /** The homepage's meta description (at most 155 characters, like every page's). */
  description:
    "A free AI assistant in Azure DevOps Boards: chat over work items, wiki and code, field suggestions, breakdowns and test steps, with your own AI key.",
} as const;
