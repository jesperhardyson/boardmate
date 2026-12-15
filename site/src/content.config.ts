// The documentation at /docs: one Markdown file per page under src/content/docs/<section>/. The section is the folder;
// `order` sorts the pages within it (sections themselves are ordered in src/lib/docs.ts).
import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const docs = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/docs" }),
  schema: () =>
    z.object({
      title: z.string(),
      /** The <title> for search results, phrased as the task people search for (default: the title). At most ~48
       *  characters leaves room for " · Boardmate"; longer ones are used as they are, up to 60. */
      seoTitle: z.string().max(60).optional(),
      /** One sentence: the page's meta description, the lead under the title and the summary on /docs. */
      description: z.string(),
      order: z.number(),
    }),
});

export const collections = { docs };
