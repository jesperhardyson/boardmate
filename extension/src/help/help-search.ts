import { DOC_LINKS, HELP_SECTIONS, STUCK_LINKS, type HelpLink, type HelpSection } from "./help-content";

export interface HelpFilterResult {
  /** False for an empty query. */
  searching: boolean;
  /** Matching rows and links, plus "About Boardmate" and "Still need help?" (which always shows) when they match. */
  count: number;
  sections: HelpSection[];
  stuck: HelpLink[];
  docs: HelpLink[];
  /** The side column's "About Boardmate" matches the query. */
  about: boolean;
}

const ABOUT_TEXT = "about version changelog source code github";
const CONTACT_TEXT = "still need help send feedback email support";

/**
 * The same matching as the site's docs search (site/src/scripts/docs-search.ts): every word, anywhere, in any order.
 * No words match everything, so an empty query keeps the whole page.
 */
export function filterHelp(query: string): HelpFilterResult {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => {
    const lower = text.toLowerCase();
    return words.every((w) => lower.includes(w));
  };
  const sections = HELP_SECTIONS.map((s) => ({
    ...s,
    rows: s.rows.filter((r) => matches([s.title, r.title, r.description, r.where, r.keywords].join(" "))),
  })).filter((s) => s.rows.length > 0);
  const links = (group: string, all: HelpLink[]) => (matches(group) ? all : all.filter((l) => matches(l.title)));
  const stuck = links("stuck", STUCK_LINKS);
  const docs = links("documentation docs", DOC_LINKS);
  const about = matches(ABOUT_TEXT);
  const rows = sections.flatMap((s) => s.rows).length;
  return {
    searching: words.length > 0,
    count: rows + stuck.length + docs.length + Number(about) + Number(matches(CONTACT_TEXT)),
    sections,
    stuck,
    docs,
    about,
  };
}
