import { SOURCE_MARKER, withoutFencedCode } from "./source-marker";
import type { ReactNode } from "react";
import { useMemo } from "preact/hooks";
import type { SourceKind, SourceRef } from "@boardmate/shared";
import { t } from "../i18n/en-chat-lazy";
import { hostedOrgName, isHostedPage, sourceHref } from "./source-href";

/*
 * Sources in the assistant's answer: "[source:<key>]" becomes a numbered chip (1, 2 … in the order
 * the sources are first used), an origin row at the top ("From the project wiki" …) and under the answer the
 * "Sources" cards with number, title, section/path and "Open ↗". Lazy part (own chunk via lazyCard in
 * ChatPanel), since it renders in every answer with sources but isn't needed for the hub's first view.
 *
 * Title, section and URL come from the sources chunk (engine) but are treated as untrusted: the text is
 * always text, and the URL becomes a link only if it starts with https://learn.microsoft.com/ (msdocs) or
 * with the organization's/collection's address or, on Services, the engine's dev.azure.com base (wiki/repo) — a second safeguard on top of the engine's. Otherwise the text shows without a link.
 */

const LICENSE = t("chat.sourcesLicense");

export { sourceHref };

export interface SourceChipProps {
  /** The marker's key (lowercase). */
  k: string;
  /** The answer's text and the known sources: the number is the source's place among the answer's used sources. */
  text: string;
  sources: ReadonlyMap<string, SourceRef>;
  /** The organization's/collection's root URL without a trailing slash. */
  orgUrl?: string;
}

/** "[source:<key>]" in the answer: a number chip (the same number as in the Sources cards) with "Source 2: <title>"
 * as accessible name, a link in a new tab like the work item chips. A disallowed URL → the number without a link;
 * unknown key → nothing (the marker is hidden). */
export function SourceChip({ k, text, sources, orgUrl }: SourceChipProps): ReactNode {
  const used = useMemo(() => usedSources(text, sources), [text, sources]);
  const n = used.findIndex((s) => s.key === k) + 1;
  if (!n) return null;
  const source = used[n - 1]!;
  const href = sourceHref(source, orgUrl, hostedOrgName(), isHostedPage());
  const label = `${t("chat.sourceN")} ${n}: ${source.title}`;
  return href ? (
    <a className={`src-num src-chip-${source.kind}`} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}>
      {n}
    </a>
  ) : (
    <span className="src-num" title={label}>
      {n}
    </span>
  );
}

/** The same marker as the markdown renderer (source-marker.ts). */
const KEY_RE = new RegExp(SOURCE_MARKER, "gi");

/** The origin row's parts in a fixed order: the project's own sources before Microsoft's. */
const ORIGIN: [SourceKind, Parameters<typeof t>[0]][] = [
  ["wiki", "chat.sourcesFromWiki"],
  ["repo", "chat.sourcesFromRepo"],
  ["msdocs", "chat.sourcesFromMsdocs"],
];
const HOST = { msdocs: LICENSE, wiki: t("chat.sourceWiki"), repo: t("chat.sourceRepo") } as const;
const OPEN = { msdocs: t("chat.sourceOpen"), wiki: t("chat.sourceOpenWiki"), repo: t("chat.sourceOpenRepo") } as const;

export interface SourcesRowProps extends Omit<SourceChipProps, "k"> {
  /** The origin row at the top of the answer instead of the cards. */
  origin?: boolean;
}

/** The answer's unique known sources in the order they were first used (the same numbering as the number chips). */
function usedSources(text: string, sources: ReadonlyMap<string, SourceRef>): SourceRef[] {
  const out = new Map<string, SourceRef>();
  for (const m of withoutFencedCode(text).matchAll(KEY_RE)) {
    const s = sources.get(m[1]!.toLowerCase());
    if (s) out.set(s.key, s);
  }
  return [...out.values()];
}

/** The sources in an answer: with `origin` the origin row ("From the project wiki and …"), otherwise the "Sources" cards
 * (number, title, section or path, host and "Open ↗"). No known sources → nothing. */
export function SourcesRow({ text, sources, orgUrl, origin }: SourcesRowProps): ReactNode {
  const used = useMemo(() => usedSources(text, sources), [text, sources]);
  if (used.length === 0) return null;
  if (origin) {
    const parts = ORIGIN.filter(([kind]) => used.some((s) => s.kind === kind)).map(([, key]) => t(key));
    return (
      <p className="src-origin">
        {`${t("chat.sourcesFrom")} ${parts.join(` ${t("chat.sourcesAnd")} `)}`}
      </p>
    );
  }
  return (
    <div className="src-row">
      <span className="src-row-label">{t("chat.sources")}</span>
      {used.map((s, i) => {
        const href = sourceHref(s, orgUrl, hostedOrgName(), isHostedPage());
        const body = (
          <>
            <span className="src-n" aria-hidden="true">
              {i + 1}
            </span>
            <span className="src-card-main">
              <span className="src-chip-title">{s.title}</span>
              <span className="src-card-meta">
                {s.detail && `${s.kind === "msdocs" ? `${t("chat.sourceSection")} ` : ""}${s.detail} · `}
                {s.kind === "msdocs" ? <span className="src-license">{LICENSE}</span> : HOST[s.kind]}
              </span>
            </span>
            {href && (
              <span className="src-open">
                {OPEN[s.kind]} <span aria-hidden="true">↗</span>
              </span>
            )}
          </>
        );
        return href ? (
          <a key={s.key} className={`src-card src-chip-${s.kind}`} href={href} target="_blank" rel="noopener noreferrer">
            {body}
          </a>
        ) : (
          <div key={s.key} className={`src-card src-chip-${s.kind}`}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
