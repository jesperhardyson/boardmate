export interface AdoDocsMeta {
  commit: string;
  builtAt: string;
  sections: number;
}

export interface AdoDocsHit {
  title: string;
  heading: string;
  snippet: string;
  url: string;
  score: number;
  /** The whole section's text (search_ado_docs gives the top hits more than the snippet). */
  text: string;
}

/** A section read by get_ado_doc, with the page's other sections (heading and url). */
export interface AdoDocsSection {
  title: string;
  heading: string;
  text: string;
  url: string;
  others: { heading: string; url: string }[];
}

/** What get_ado_doc looks up: a source key from an earlier hit, a title/heading or a learn url. */
export interface AdoDocsLookup {
  sourceKey?: string;
  title?: string;
  url?: string;
}
