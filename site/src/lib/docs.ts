// The documentation's structure: the sections in order, and the pages of each, read from the `docs` collection.
// Pages, the sidebar, breadcrumbs, prev/next and the /docs landing all come from here.
import { getCollection, type CollectionEntry } from "astro:content";

export type DocEntry = CollectionEntry<"docs">;

export const DOC_SECTIONS = [
  {
    id: "getting-started",
    label: "Getting started",
    summary: "Install Boardmate, connect your AI provider, choose projects and ask your first question.",
    icon: "rocket",
  },
  {
    id: "guides",
    label: "Guides",
    summary: "The chat, the field panel, the menus and sidebar, Insights, Break down, test steps and code.",
    icon: "book",
  },
  {
    id: "administration",
    label: "Administration",
    summary: "Organization and project settings: plan, AI provider, projects, templates and sources.",
    icon: "settings",
  },
  {
    id: "security",
    label: "Security and data",
    summary: "What Boardmate stores and where, whose permissions it uses and what the AI provider sees.",
    icon: "shield",
  },
  {
    id: "troubleshooting",
    label: "Troubleshooting and FAQ",
    summary: "Messages you may see, what they mean and what to do, plus common questions.",
    icon: "lifebuoy",
  },
] as const;

export type SectionId = (typeof DOC_SECTIONS)[number]["id"];

export interface DocPage {
  entry: DocEntry;
  section: (typeof DOC_SECTIONS)[number];
  /** The page's path below /docs/, e.g. "guides/chat". */
  slug: string;
  href: string;
  title: string;
  description: string;
}

/** Every page in reading order: by section, then by `order`. */
export async function docPages(): Promise<DocPage[]> {
  const entries = await getCollection("docs");
  const pages: DocPage[] = [];
  for (const section of DOC_SECTIONS) {
    entries
      .filter((e) => e.id.split("/")[0] === section.id)
      .sort((a, b) => a.data.order - b.data.order)
      .forEach((entry) =>
        pages.push({
          entry,
          section,
          slug: entry.id,
          href: `/docs/${entry.id}/`,
          title: entry.data.title,
          description: entry.data.description,
        }),
      );
  }
  const orphans = entries.filter((e) => !pages.some((p) => p.entry === e));
  if (orphans.length) throw new Error(`Docs pages outside a known section: ${orphans.map((e) => e.id).join(", ")}`);
  return pages;
}

/** The sections with their pages, for the sidebar and the landing. */
export async function docTree() {
  const pages = await docPages();
  return DOC_SECTIONS.map((section) => ({ ...section, pages: pages.filter((p) => p.section.id === section.id) }));
}
