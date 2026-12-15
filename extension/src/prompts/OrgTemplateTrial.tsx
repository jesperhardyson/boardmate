import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { StoredPromptTemplate } from "./template-store";
import type { AdoProject } from "../api/projects-client";
import { t } from "../i18n/en-templates-panel";
import { TemplateTrial } from "./TemplateTrial";
import type { OrgTemplateOps } from "./TemplatesPanel";

// Trial run for organization templates (lazy chunk): first choose a
// project (searchable, only projects where Boardmate is on), then a work item with the # search in that project.
// The template runs with the project's ID, so the engine reads with the user's access to that project and sends along its context.

export interface OrgTemplateTrialProps {
  draft: StoredPromptTemplate | null;
  dirty: boolean;
  ops: Pick<OrgTemplateOps, "trialProjects" | "trialFor">;
}

/** The projects shown in the list before searching further. */
const MAX_SHOWN = 8;

export function OrgTemplateTrial({ draft, dirty, ops }: OrgTemplateTrialProps) {
  const [projects, setProjects] = useState<readonly AdoProject[] | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<AdoProject | null>(null);
  const [context, setContext] = useState<string | undefined>(undefined);
  // Focus follows the switch: after a choice to "Change project", after "Change project" to the search box.
  const focusNext = useRef<"change" | "search" | null>(null);
  const changeRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const target = focusNext.current === "change" ? changeRef.current : focusNext.current === "search" ? searchRef.current : null;
    if (target) {
      target.focus();
      focusNext.current = null;
    }
  });

  useEffect(() => {
    let live = true;
    ops.trialProjects().then(
      (list) => live && setProjects(list),
      () => live && setProjects(null),
    );
    return () => {
      live = false;
    };
  }, [ops]);

  const bound = useMemo(() => (picked ? ops.trialFor(picked.id) : null), [ops, picked]);

  useEffect(() => {
    if (!bound) return;
    let live = true;
    setContext(undefined);
    bound.loadProjectContext().then(
      (text) => live && setContext(text),
      () => live && setContext(""),
    );
    return () => {
      live = false;
    };
  }, [bound]);

  if (picked && bound) {
    return (
      <div className="td-trial-body">
        <p className="td-trial-project">
          {t("trial.projectPicked")} <strong>{picked.name}</strong>{" "}
          <button
            ref={changeRef}
            type="button"
            className="btn-link"
            onClick={() => {
              focusNext.current = "search";
              setPicked(null);
            }}
          >
            {t("trial.projectChange")}
          </button>
        </p>
        <TemplateTrial key={picked.id} draft={draft} dirty={dirty} context={context} ops={bound} />
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const matches = (projects ?? []).filter((p) => !q || p.name.toLowerCase().includes(q));
  return (
    <div className="td-trial-body">
      <div className="dt-field">
        {projects === undefined ? (
          <p className="ps-muted" role="status">
            {t("trial.projectsLoading")}
          </p>
        ) : projects === null ? (
          <p className="tmpl-warn" role="alert">
            {t("trial.projectsFailed")}
          </p>
        ) : projects.length === 0 ? (
          <p className="ps-muted">{t("trial.projectsNone")}</p>
        ) : (
          <>
            <label htmlFor="td-trial-project">{t("trial.project")}</label>
            <input
              ref={searchRef}
              id="td-trial-project"
              type="search"
              placeholder={t("trial.projectSearch")}
              value={query}
              onInput={(e) => setQuery(e.currentTarget.value)}
            />
            {matches.length === 0 ? (
              <p className="ps-muted">{t("trial.projectsNoMatch")}</p>
            ) : (
              <ul className="td-project-list" aria-label={t("trial.project")}>
                {matches.slice(0, MAX_SHOWN).map((p) => (
                  <li key={p.id}>
                    <button type="button" className="td-project" onClick={() => {
                        focusNext.current = "change";
                        setPicked(p);
                      }}>
                      {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
