import type { SourceRef } from "@boardmate/shared";
import { fill, t } from "../i18n/en-panel-run";
import { hostedOrgName, isHostedPage, sourceHref } from "../chat/source-href";

/** "Based on": the template's wiki pages (step C) as links, and a notice for pages that couldn't be read. */
export function BuiltOn({ sources, unread, orgUrl }: { sources: readonly SourceRef[]; unread: number; orgUrl?: string }) {
  const hostName = hostedOrgName();
  return (
    <div className="built-on">
      {sources.length > 0 && (
        <p>
          <span className="built-on-label">{t("builtOn.label")}</span>{" "}
          {sources.map((s, i) => {
            // The same check as the chat's source chips: otherwise just the title as text.
            const href = sourceHref(s, orgUrl, hostName, isHostedPage());
            return (
              <span key={s.key}>
                {i > 0 && ", "}
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {s.title}
                  </a>
                ) : (
                  s.title
                )}
              </span>
            );
          })}
        </p>
      )}
      {unread > 0 && (
        <p className="dt-note" role="status">
          {unread === 1 ? t("builtOn.unreadOne") : fill(t("builtOn.unreadMany"), { n: unread })}
        </p>
      )}
    </div>
  );
}
