import { useState } from "preact/hooks";
import type { AdoProject } from "../api/projects-client";
import { fill, t } from "../i18n/en-org";

export interface ProjectPickerProps {
  projects: readonly AdoProject[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  /** Short line about what the project has turned on; undefined = unknown (no line). */
  summaryFor?: (projectId: string) => string | undefined;
  /** "organization" or "collection": the page's wording. */
  scopeWord: string;
}

/** Selected projects: search box, Select all and Clear selection (for the visible projects) and a list of checkboxes. */
export function ProjectPicker({ projects, selectedIds, onChange, summaryFor, scopeWord }: ProjectPickerProps) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = q ? projects.filter((p) => p.name.toLowerCase().includes(q)) : projects;
  const selected = new Set(selectedIds);

  function toggle(id: string): void {
    onChange(selected.has(id) ? selectedIds.filter((i) => i !== id) : [...selectedIds, id]);
  }
  const selectAll = () => onChange([...selectedIds, ...filtered.map((p) => p.id).filter((id) => !selected.has(id))]);
  const selectNone = () => {
    const shown = new Set(filtered.map((p) => p.id));
    onChange(selectedIds.filter((id) => !shown.has(id)));
  };

  return (
    <div className="project-picker">
      <div className="org-picker-tools">
        <input type="search" placeholder={t("scope.search")} aria-label={t("scope.searchLabel")} value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
        <button type="button" className="btn-link" onClick={selectAll} disabled={filtered.length === 0}>
          {t("scope.selectAll")}
        </button>
        <button type="button" className="btn-link" onClick={selectNone} disabled={filtered.length === 0}>
          {t("scope.selectNone")}
        </button>
      </div>
      {projects.length === 0 ? (
        <p className="dt-note">{fill(t("scope.none"), { scope: scopeWord })}</p>
      ) : filtered.length === 0 ? (
        <p className="dt-note">{t("scope.noMatch")}</p>
      ) : (
        <ul className="project-picker-list" aria-label={t("scope.list")}>
          {filtered.map((p) => {
            const summary = summaryFor?.(p.id);
            return (
              <li key={p.id}>
                <label className="project-picker-row">
                  <input
                    type="checkbox"
                    checked={selected.has(p.id)}
                    onChange={() => toggle(p.id)}
                    aria-label={p.name}
                    aria-describedby={summary ? `org-pp-${p.id}` : undefined}
                  />
                  <strong className="org-picker-name">{p.name}</strong>
                  {summary && (
                    <span className="org-picker-summary" id={`org-pp-${p.id}`}>
                      {summary}
                    </span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
