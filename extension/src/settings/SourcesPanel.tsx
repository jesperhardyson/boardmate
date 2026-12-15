import type { ReactNode } from "react";
import { useEffect, useState } from "preact/hooks";
import type { DocCapabilities, DocSourcesFound, DocSourcesStatus, FoundRepo, FoundWiki, SourceStatus } from "@boardmate/shared";
import type { CodeSettings } from "@boardmate/shared/src/code-settings";
import { fill, SOURCE_STATUS, SOURCE_STATUS_HINT, t } from "../i18n/en-settings-panels";
import { CODE_STATUS, enCodeSettings } from "../i18n/en-code-settings";
import { InfoNote } from "./InfoNote";
import { StatusPill, type PillTone } from "./PanelCard";
import { SectionSkeleton } from "../ui/SectionSkeleton";

export interface SourcesPanelProps {
  caps: DocCapabilities;
  onCaps: (v: DocCapabilities) => void;
  /** null = the code settings couldn't be read (then never saved). */
  code: CodeSettings | null;
  onCode: (v: CodeSettings) => void;
  /** null = the status couldn't be read; then no status is shown. */
  status: DocSourcesStatus | null;
  /** The project's repos for the code selection; null = couldn't be read. */
  loadRepos: () => Promise<{ id: string; name: string }[] | null>;
  /** "Found in the project"; null = couldn't be read. */
  loadFound: () => Promise<DocSourcesFound | null>;
}

function Switch({ on, label, onToggle, disabled }: { on: boolean; label: string; onToggle: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" className="ps-switch ps-switch-sm" aria-checked={on} aria-label={label} disabled={disabled} onClick={onToggle}>
      <span aria-hidden="true" />
    </button>
  );
}

/** The source's status pill: On / Off, or what stands in the way (pending approval, unavailable). No status = On. */
function sourcePill(on: boolean, status: SourceStatus | null, empty?: string): { text: string; tone: PillTone } {
  if (!on) return { text: SOURCE_STATUS.off, tone: "neutral" };
  if (status === "pending-approval" || status === "unavailable") return { text: SOURCE_STATUS[status], tone: "attention" };
  // Active, but nothing to read yet (e.g. no wiki in the project).
  return { text: empty ?? SOURCE_STATUS.active, tone: "ok" };
}

/** One source as a card: switch, title, description and status; what's below shows only while the source is on. */
function SourceCard(props: { title: string; desc: string; on: boolean; onToggle: () => void; pill: { text: string; tone: PillTone }; hint?: string; children?: ReactNode }) {
  return (
    <div className="ps-source">
      <div className="ps-source-head">
        <Switch on={props.on} label={props.title} onToggle={props.onToggle} />
        <div className="ps-source-text">
          <strong>{props.title}</strong>
          <span className="ps-muted">{props.desc}</span>
          {props.hint && <span className="ps-muted">{props.hint}</span>}
        </div>
        <StatusPill tone={props.pill.tone} text={props.pill.text} />
      </div>
      {props.on && props.children && <div className="ps-source-more">{props.children}</div>}
    </div>
  );
}

function DocIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
      <path d="M5 4h10l4 4v12H5z" />
    </svg>
  );
}

function FoundList({ items, label }: { items: ReactNode[] | null | undefined; label: string }) {
  return (
    <div className="ps-found">
      <span className="ps-found-title">{t("src.found")}</span>
      {items === undefined ? (
        <SectionSkeleton label={t("src.foundLoading")} />
      ) : items === null ? (
        <p className="ps-muted">{t("src.foundFailed")}</p>
      ) : items.length === 0 ? (
        <p className="ps-muted">{t("src.foundNone")}</p>
      ) : (
        <ul aria-label={label}>{items}</ul>
      )}
    </div>
  );
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : fill(many, { n }));

function wikiMeta(w: FoundWiki): string {
  const kind = w.kind === "code" ? [t("src.codeWiki"), ...(w.path ? [w.path] : [])] : [t("src.projectWiki")];
  const pages =
    w.pages === null ? t("src.pagesUnknown") : w.capped ? fill(t("src.pagesMore"), { n: w.pages }) : plural(w.pages, t("src.pagesOne"), t("src.pages"));
  return [...kind, pages].join(" · ");
}

function repoMeta(r: FoundRepo): string {
  if (r.mdFiles === null) return t("src.mdFilesUnknown");
  if (r.capped) return fill(t("src.mdFilesMore"), { n: r.mdFiles });
  return r.mdFiles === 0 ? t("src.mdFilesNone") : plural(r.mdFiles, t("src.mdFilesOne"), t("src.mdFiles"));
}

/**
 * The Sources panel (lazy, S7): four sources as the same card (the three documentation sources and Code and pull
 * requests), each with a switch, status pill and, while on, what's in the project. Saved with the save bar
 * (the capabilities:<project> and code:<project> documents).
 */
export function SourcesPanel({ caps, onCaps, code, onCode, status, loadRepos, loadFound }: SourcesPanelProps) {
  const [found, setFound] = useState<DocSourcesFound | null | undefined>(undefined);
  const [repos, setRepos] = useState<{ id: string; name: string }[] | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    loadFound().then(
      (f) => live && setFound(f),
      () => live && setFound(null),
    );
    loadRepos().then(
      (r) => live && setRepos(r),
      () => live && setRepos(null),
    );
    return () => {
      live = false;
    };
  }, []);

  // "Found in the project" only for a source that's on (an off source reads nothing).
  const row = (key: "wiki" | "repoDocs", desc: string, extra?: ReactNode, empty?: string) => {
    const on = caps[key];
    const st = status?.[key] ?? null;
    return (
      <SourceCard
        title={t(`src.${key}`)}
        desc={desc}
        on={on}
        onToggle={() => onCaps({ ...caps, [key]: !on })}
        pill={sourcePill(on, st, st === "active" || st === null ? empty : undefined)}
        hint={on && st ? SOURCE_STATUS_HINT[st] : undefined}
      >
        {extra}
      </SourceCard>
    );
  };

  const wikis = found === undefined ? undefined : found?.wikis ?? null;
  const foundRepos = found === undefined ? undefined : found?.repos ?? null;
  const wikiItems =
    wikis &&
    wikis.map((w) => (
      <li key={`${w.kind}:${w.name}`}>
        <DocIcon />
        <span className="ps-found-name">{w.name}</span>
        <span className="ps-muted">{wikiMeta(w)}</span>
      </li>
    ));
  const repoItems =
    foundRepos && [
      ...foundRepos.map((r) => (
        <li key={r.name}>
          <DocIcon />
          <span className="ps-found-name">{r.name}</span>
          <span className="ps-muted">{repoMeta(r)}</span>
        </li>
      )),
      ...(found?.moreRepos ? [<li key="more" className="ps-muted">{fill(t("src.moreRepos"), { n: found.moreRepos })}</li>] : []),
    ];

  return (
    <div className="ps-stack ps-sources">
      <p className="ps-lead">{t("src.intro")}</p>
      {row("wiki", t("src.wikiDesc"), <FoundList items={wikiItems === undefined ? undefined : wikiItems} label={t("src.wiki")} />, wikis?.length === 0 ? t("src.wikiEmpty") : undefined)}
      {row("repoDocs", t("src.repoDocsDesc"), <FoundList items={repoItems === undefined ? undefined : repoItems} label={t("src.repoDocs")} />)}
      {code ? <CodeRows code={code} onCode={onCode} repos={repos} status={status?.repoDocs ?? null} /> : <p className="chat-error" role="alert">{t("src.codeFailed")}</p>}

      <InfoNote>{t("src.footer")}</InfoNote>
    </div>
  );
}

function CodeRows({
  code,
  onCode,
  repos,
  status,
}: {
  code: CodeSettings;
  onCode: (v: CodeSettings) => void;
  repos: { id: string; name: string }[] | null | undefined;
  status: SourceStatus | null;
}) {
  const set = (patch: Partial<CodeSettings>) => onCode({ ...code, ...patch });
  const chosen = code.repos === "all" ? null : code.repos;
  const known = new Set((repos ?? []).map((r) => r.id.toLowerCase()));
  const toggleRepo = (id: string) => {
    const list = chosen ?? [];
    set({ repos: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] });
  };
  const check = (id: string, label: string) => (
    <label key={id} className="ps-check">
      <input type="checkbox" checked={chosen?.includes(id) ?? false} onChange={() => toggleRepo(id)} />
      <span>{label}</span>
    </label>
  );
  return (
    // The same card as the documentation sources, no frame of its own.
    <SourceCard
      title={t("src.codeTitle")}
      desc={t("src.codeDesc")}
      on={code.enabled}
      onToggle={() => set({ enabled: !code.enabled })}
      pill={sourcePill(code.enabled, status)}
      hint={code.enabled && status && status !== "active" ? CODE_STATUS[status] : undefined}
    >
      <p className="dt-note dt-warning" role="note">
        {enCodeSettings.warning}
      </p>
      <div className="ps-cols">
        <fieldset className="ps-col">
          <legend className="ps-found-title">{t("src.repos")}</legend>
          <label className="ps-check">
            <input type="radio" name="ps-code-repos" checked={chosen === null} onChange={() => set({ repos: "all" })} />
            <span>{t("src.allRepos")}</span>
          </label>
          <label className="ps-check">
            <input type="radio" name="ps-code-repos" checked={chosen !== null} onChange={() => set({ repos: chosen ?? [] })} />
            <span>{t("src.chosenRepos")}</span>
          </label>
          {chosen !== null && (
            <div className="ps-repo-list" role="group" aria-label={t("src.chosenRepos")}>
              {repos === undefined && <span className="ps-muted">{t("src.reposLoading")}</span>}
              {repos === null && <span className="ps-muted">{enCodeSettings.reposFailed}</span>}
              {(repos ?? []).map((r) => check(r.id, r.name))}
              {/* Selected repos that no longer exist (or when the list couldn't be read). */}
              {chosen.filter((id) => !known.has(id.toLowerCase())).map((id) => check(id, repos ? `${id} ${enCodeSettings.gone}` : id))}
            </div>
          )}
          {chosen?.length === 0 && <p className="dt-note dt-warning">{enCodeSettings.noRepos}</p>}
        </fieldset>
        <fieldset className="ps-col">
          <legend className="ps-found-title">{t("src.parts")}</legend>
          <label className="ps-check">
            <input type="checkbox" checked={code.pullRequests} onChange={(e) => set({ pullRequests: e.currentTarget.checked })} />
            <span>{t("src.pr")}</span>
          </label>
          <label className="ps-check">
            <input type="checkbox" checked={code.files} onChange={(e) => set({ files: e.currentTarget.checked })} />
            <span>{t("src.files")}</span>
          </label>
          <label className="ps-check">
            <input
              type="checkbox"
              checked={code.pullRequests && code.diff}
              disabled={!code.pullRequests}
              onChange={(e) => set({ diff: e.currentTarget.checked })}
            />
            <span>
              {t("src.diff")}
              <span className="ps-desc">{t("src.diffHint")}</span>
            </span>
          </label>
        </fieldset>
      </div>
      <p className="ps-muted">{enCodeSettings.repoDocs}</p>
    </SourceCard>
  );
}
