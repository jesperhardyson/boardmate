import type { ReactNode } from "react";
import { useRef, useState } from "preact/hooks";
import type { SseChunk, WorkItemRef } from "@boardmate/shared";
import { DEFAULT_TEMPLATES, type DefaultTemplate } from "@boardmate/shared/src/default-templates";
import { compareText } from "@boardmate/shared/src/text-compare";
import type { StoredPromptTemplate } from "./template-store";
import type { ProjectField } from "../api/project-fields-client";
import type { PromptPreview } from "@boardmate/shared/src/ai/engine/prompts/prompt-preview";
import type { WikiPageOption } from "../api/wiki-pages-client";
import { fieldTitle } from "../i18n/en-field-names";
import { fill, t } from "../i18n/en-templates-panel";
import { t as tf } from "../i18n/en-templates";
import { enStandard, t as ts, fill as fillStd, type StandardStringKey } from "../i18n/en-standard-templates";
import { lazyPanel } from "../settings/lazy-panel";
import { standardName } from "./standard-names";
import { InfoNote } from "../settings/InfoNote";
import type { StandardCopy } from "./template-form";
import type { DrawerStart, OrgTemplateDrawerProps, TemplateDrawerProps } from "./TemplateDrawer";
import type { AdoProject } from "../api/projects-client";
import type { FieldRoleRow } from "../api/field-roles-client";
import { roleForStandardTarget, type FieldRole, type FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import "./templates-panel.css";

// The Prompt templates panel in project settings (lazy), and the same list for the organization's templates (`scope: "org"`).
// S6: an info box with "How templates work", a toolbar (search, filter pills with counts, New template), the list
// grouped in boxes, and hiding (saved with the save bar); the help and the edit drawer are lazy chunks of their own.

/** What index.tsx gives the panel: the templates' write paths and the editor's reads. */
export interface TemplateOps {
  onCreate: (t: StoredPromptTemplate) => Promise<void>;
  onUpdate: (t: StoredPromptTemplate) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  /** The project's fields for "Writes to" and the variables; an error gives the standard fields. */
  loadFields: () => Promise<readonly ProjectField[]>;
  /** The project's wiki pages; null = couldn't be fetched. */
  loadWikiPages: () => Promise<readonly WikiPageOption[] | null>;
  /** The project context (the context:<project> document). */
  loadProjectContext: () => Promise<string>;
  /** The hub's Project context; missing when the ADO address couldn't be determined. */
  projectContextUrl?: string;
  /** The project's name for the editor's header ("Project template · {project}"); missing = unknown. */
  projectName?: string;
  onPreview: (t: StoredPromptTemplate, workItemId: number) => Promise<PromptPreview>;
  onPreviewRun: (t: StoredPromptTemplate, workItemId: number, signal: AbortSignal) => AsyncIterable<SseChunk>;
  /** The chat's # search. */
  suggestWorkItems: (q: string) => Promise<WorkItemRef[]>;
  /** The most recently changed work items in the project (before anything is typed). */
  recentWorkItems: () => Promise<WorkItemRef[]>;
}

/** The templates' write paths and the editor's fields (project and organization). */
export type TemplateWriteOps = Pick<TemplateOps, "onCreate" | "onUpdate" | "onDelete" | "loadFields">;
/** The trial run's reads for a project. */
export type TrialOps = Pick<TemplateOps, "onPreview" | "onPreviewRun" | "suggestWorkItems" | "recentWorkItems">;

/** The organization's templates: the write paths, and Trial run in a chosen project. */
export interface OrgTemplateOps extends TemplateWriteOps {
  /** The projects Trial run can choose from (where Boardmate is on). */
  trialProjects: () => Promise<readonly AdoProject[]>;
  /** The trial run's reads and the project context for a project. */
  trialFor: (projectId: string) => TrialOps & { loadProjectContext: () => Promise<string> };
}

export interface OrgTemplatesPanelProps {
  scope: "org";
  org: StoredPromptTemplate[];
  ops: OrgTemplateOps;
  /** Template ID → number of projects that hide the template; missing = unknown (then nothing is shown about it). */
  hiddenIn?: ReadonlyMap<string, number>;
}

export interface TemplatesPanelProps {
  scope?: "project";
  own: StoredPromptTemplate[];
  org: StoredPromptTemplate[];
  /** The draft's hidden IDs (organization and standard templates). */
  hidden: readonly string[];
  onHidden: (next: string[]) => void;
  /** Type name → ADO category; missing = unknown. */
  typeCategories?: Readonly<Record<string, string>>;
  /** Wiki under Boardmate's sources (the draft). */
  wikiEnabled: boolean;
  /** The project's types for "Applies to types"; missing = unknown. */
  projectTypes?: readonly string[];
  /** The field roles table and the (unsaved) mapping: which types lack a standard template's target field. Missing = unknown. */
  fieldRoleRows?: readonly FieldRoleRow[];
  roleMapping?: FieldRoleMapping;
  ops: TemplateOps;
}

const TemplateDrawer = lazyPanel<TemplateDrawerProps | OrgTemplateDrawerProps>(() => import("./TemplateDrawer").then((m) => m.TemplateDrawer));
const TemplatesHelp = lazyPanel<{ onUseExample: () => void; projectContextUrl?: string }>(() =>
  import("./TemplatesHelp").then((m) => m.TemplatesHelp),
);

type Filter = "all" | "standard" | "org" | "project";

// The state is remembered per user in the browser; collapsed at first. Without storage it applies in memory.
const helpKey = (org: boolean) => (org ? "dt.org.templatesHelpOpen" : "dt.project.templatesHelpOpen");
function readHelpOpen(org: boolean): boolean {
  try {
    return window.localStorage.getItem(helpKey(org)) === "1";
  } catch {
    return false;
  }
}
function writeHelpOpen(org: boolean, open: boolean): void {
  try {
    window.localStorage.setItem(helpKey(org), open ? "1" : "0");
  } catch {
    // no storage: the state only applies to this view
  }
}

/** The category's display name; an unknown category is shown with its reference name. */
function categoryLabel(c: string): string {
  const key = `cat.${c}`;
  return Object.hasOwn(enStandard, key) ? ts(key as StandardStringKey) : c;
}

/** The project's types in the template's categories, sorted. */
function typesFor(tmpl: DefaultTemplate, typeCategories: Readonly<Record<string, string>> | undefined): string[] {
  const categories: readonly string[] | undefined = tmpl.categories;
  if (!categories || !typeCategories) return [];
  return Object.entries(typeCategories)
    .filter(([, c]) => categories.includes(c))
    .map(([type]) => type)
    .sort(compareText);
}

function targetText(tmpl: DefaultTemplate): string {
  if (!tmpl.target) return ts("std.targetNone");
  if (tmpl.fallbackTarget) return fillStd(ts("std.targetFallback"), { field: fieldTitle(tmpl.target), fallback: fieldTitle(tmpl.fallbackTarget) });
  // The title has no role; the other targets go via the field mapping.
  return tmpl.target === "System.Title" ? fieldTitle(tmpl.target) : fillStd(ts("std.targetRole"), { field: fieldTitle(tmpl.target) });
}

function appliesText(tmpl: DefaultTemplate, types: string[]): string {
  if (!tmpl.categories) return ts("std.allTypes");
  const categories = tmpl.categories.map(categoryLabel).join(", ");
  return types.length ? fillStd(ts("std.appliesTypes"), { categories, types: types.join(", ") }) : categories;
}

/** Does the type have the role's field? The unsaved mapping first ("none" = no), else the suggestion. Unknown type = yes. */
function typeHasRole(type: string, role: FieldRole, rows: readonly FieldRoleRow[], mapping: FieldRoleMapping | undefined): boolean {
  const row = rows.find((r) => r.type.toLowerCase() === type.toLowerCase());
  if (!row) return true;
  const entry = mapping && Object.entries(mapping).find(([t]) => t.toLowerCase() === type.toLowerCase())?.[1];
  if (entry && Object.hasOwn(entry, role)) {
    const chosen = entry[role];
    return chosen != null && row.roles[role]?.candidates.some((c) => c.ref.toLowerCase() === chosen.toLowerCase()) === true;
  }
  return !!(row.roles[role]?.suggested ?? row.roles[role]?.current);
}

/**
 * The template's types that lack both its target and fallback field (the field panel hides it there).
 * Only templates for some categories: a generic one (all types) would list most of the project's types.
 */
function typesWithoutTarget(tmpl: DefaultTemplate, types: string[], rows: readonly FieldRoleRow[] | undefined, mapping: FieldRoleMapping | undefined): string[] {
  if (!rows || !tmpl.categories) return [];
  const roles = [tmpl.target, tmpl.fallbackTarget].filter(Boolean).map(roleForStandardTarget);
  // A fixed field (the title) or no target: nothing to check.
  if (roles.length === 0 || roles.some((r) => r === null)) return [];
  return types.filter((type) => !roles.some((r) => typeHasRole(type, r!, rows, mapping)));
}

/**
 * A standard template's example as readable text (raw tags were hard to read): list items as "- ", blocks on their
 * own lines, no tags. Only for the built-in examples (static, ours); shown as text, never as HTML.
 */
function exampleText(example: string): string {
  return example
    .replace(/<li>/g, "- ")
    .replace(/<\/(p|li|h\d|ul|ol)>|<br\s*\/?>/g, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** The field chip: the field(s) the template writes to; a checklist review writes none. */
function fieldTag(x: StoredPromptTemplate): string {
  if (x.targets?.length) return x.targets.map(fieldTitle).join(", ");
  return x.target ? fieldTitle(x.target) : t("textOnly");
}

interface RowProps {
  id: string;
  title: string;
  desc: string;
  /** A muted line under the description (e.g. types without the target field). */
  note?: string;
  /** Badges after the name (e.g. "2 wiki pages"); "Hidden" is added for a hidden template. */
  badges?: string[];
  tag?: string;
  inactive?: boolean;
  /** The details are expanded: the actions stay visible. */
  expanded?: boolean;
  actions: ReactNode;
  details?: ReactNode;
}

/**
 * A template row: name with badges, description and the field chip; the actions show on hover and keyboard
 * focus (always on touch screens). A hidden template is toned down with the Hidden badge.
 */
function Row({ id, title, desc, note, badges = [], tag, inactive, expanded, actions, details }: RowProps) {
  return (
    <li className={`tp-row${inactive ? " is-inactive" : ""}${expanded ? " is-expanded" : ""}`} data-template-id={id}>
      <div className="tp-row-main">
        <div className="tp-row-text">
          <span className="tp-row-name">
            <strong id={`tp-title-${id}`}>{title}</strong>
            {inactive && <span className="tp-badge">{t("hidden")}</span>}
            {badges.map((b) => (
              <span key={b} className="tp-badge is-outline">
                {b}
              </span>
            ))}
          </span>
          {desc && <span className="tp-desc">{desc}</span>}
          {note && <span className="tp-desc tp-note">{note}</span>}
        </div>
        {tag && <span className="tp-tag">{tag}</span>}
        <div className="tp-actions">{actions}</div>
      </div>
      {details}
    </li>
  );
}

const NO_HIDDEN: readonly string[] = [];

export function TemplatesPanel(props: TemplatesPanelProps | OrgTemplatesPanelProps) {
  const isOrg = props.scope === "org";
  const { org } = props;
  const own = props.scope === "org" ? [] : props.own;
  const hidden = props.scope === "org" ? NO_HIDDEN : props.hidden;
  const typeCategories = props.scope === "org" ? undefined : props.typeCategories;
  const fieldRoleRows = props.scope === "org" ? undefined : props.fieldRoleRows;
  const roleMapping = props.scope === "org" ? undefined : props.roleMapping;
  const hiddenIn = props.scope === "org" ? props.hiddenIn : undefined;
  const projectContextUrl = props.scope === "org" ? undefined : props.ops.projectContextUrl;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [helpOpen, setHelpOpen] = useState(() => readHelpOpen(isOrg));
  const [shown, setShown] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerStart | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const newButton = useRef<HTMLButtonElement>(null);

  const hiddenSet = new Set(hidden);
  const q = query.trim().toLowerCase();
  const match = (x: { title: string; description: string }) =>
    !q || x.title.toLowerCase().includes(q) || x.description.toLowerCase().includes(q);
  const ownShown = own.filter(match);
  const orgShown = org.filter(match);
  // The page's language: names translated, instructions as they are (English, for the model).
  const stdShown = DEFAULT_TEMPLATES.map((d) => ({ ...d, title: standardName(d, "title"), description: standardName(d, "description") })).filter(match);
  const counts: Record<Filter, number> = {
    all: ownShown.length + orgShown.length + stdShown.length,
    standard: stdShown.length,
    org: orgShown.length,
    project: ownShown.length,
  };
  const visible = (f: Filter) => filter === "all" || filter === f;

  const toggleHidden = (id: string) => {
    if (props.scope !== "org") props.onHidden(hiddenSet.has(id) ? hidden.filter((x) => x !== id) : [...hidden, id]);
  };
  const toggleShown = (id: string) => setShown((s) => (s === id ? null : id));

  const showButton = (id: string) => (
    <button
      type="button"
      className="tp-act"
      aria-expanded={shown === id}
      aria-controls={shown === id ? `tp-details-${id}` : undefined}
      aria-describedby={`tp-title-${id}`}
      onClick={() => toggleShown(id)}
    >
      {t("details")}
    </button>
  );
  const hideButton = (id: string) =>
    !isOrg && (
    <button type="button" className="tp-act" aria-describedby={`tp-title-${id}`} onClick={() => toggleHidden(id)}>
      {hiddenSet.has(id) ? t("unhide") : t("hide")}
    </button>
  );

  const editButton = (x: StoredPromptTemplate) => (
    <button type="button" className="tp-act" aria-describedby={`tp-title-${x.id}`} onClick={() => setDrawer({ kind: "edit", template: x })}>
      {t("edit")}
    </button>
  );

  /** The organization's row: the description and in how many projects the template is hidden (when the overview exists). */
  function orgDesc(x: StoredPromptTemplate): string {
    if (!hiddenIn) return x.description;
    const n = hiddenIn.get(x.id) ?? 0;
    return [x.description, n > 0 ? fill(t("hiddenIn"), { n }) : t("shownEverywhere")].filter(Boolean).join(" · ");
  }

  function copyOf(d: DefaultTemplate): StandardCopy {
    const types = typesFor(d, typeCategories);
    return {
      title: d.title,
      description: d.description,
      system: d.system,
      ...(d.example ? { example: d.example } : {}),
      format: d.format,
      ...(d.target ? { target: d.target } : {}),
      types,
      typesUnknown: !!d.categories && types.length === 0,
    };
  }

  // The standard templates grouped by first category (all types last), in catalog order.
  const stdGroups = new Map<string, DefaultTemplate[]>();
  for (const d of stdShown) {
    const key = d.categories?.[0] ? categoryLabel(d.categories[0]) : t("group.allTypes");
    stdGroups.set(key, [...(stdGroups.get(key) ?? []), d]);
  }
  const allTypesKey = t("group.allTypes");
  const stdOrdered = [...stdGroups].sort(([a], [b]) => (a === allTypesKey ? 1 : 0) - (b === allTypesKey ? 1 : 0));

  function onDrawerClose(result?: "saved" | "deleted"): void {
    setDrawer(null);
    if (result) setNotice(t(result === "deleted" ? "deleted" : "saved"));
    // The deleted template's Edit no longer exists: focus to + New template.
    if (result === "deleted") setTimeout(() => newButton.current?.focus(), 0);
  }

  const heading = (text: string) => <h3 className="tp-group">{text}</h3>;
  const wikiBadge = (n: number) => (n === 1 ? t("wikiPagesOne") : fill(t("wikiPages"), { n }));

  return (
    <div className="ps-stack">
      <InfoNote
        action={
          <button
            type="button"
            className="ps-info-action"
            aria-expanded={helpOpen}
            aria-controls="tp-help-body"
            onClick={() => {
              setHelpOpen(!helpOpen);
              writeHelpOpen(isOrg, !helpOpen);
            }}
          >
            {t("help.toggle")}
          </button>
        }
      >
        {t(isOrg ? "introOrg" : "intro")}
      </InfoNote>
      {helpOpen && (
        <div id="tp-help-body" className="tp-help">
          <TemplatesHelp onUseExample={() => setDrawer({ kind: "example" })} projectContextUrl={projectContextUrl} />
        </div>
      )}

      <div className="tp-toolbar">
        <input
          type="search"
          className="tp-search"
          placeholder={t("search")}
          aria-label={t("searchLabel")}
          value={query}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        <div className="tp-filters" role="group" aria-label={t("filters")}>
          {(isOrg ? (["all", "standard", "org"] as const) : (["all", "standard", "org", "project"] as const)).map((f) => (
            <button key={f} type="button" className="tp-filter" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(`filter.${f}`)} <span className="tp-count">{counts[f]}</span>
            </button>
          ))}
        </div>
        <button ref={newButton} type="button" className="btn-primary tp-new" onClick={() => setDrawer({ kind: "new" })}>
          {t("newTemplate")}
        </button>
      </div>

      {notice && (
        <p className="ps-muted" role="status">
          {notice}
        </p>
      )}
      {counts.all === 0 && q && <p className="ps-muted">{t("noMatch")}</p>}

      {!isOrg && visible("project") && (
        <section aria-label={t("group.project")}>
          {heading(t("group.project"))}
          {ownShown.length === 0 ? (
            !q && <p className="ps-muted">{t("noProject")}</p>
          ) : (
            <ul className="tp-list">
              {ownShown.map((x) => (
                <Row
                  key={x.id}
                  id={x.id}
                  title={x.title}
                  desc={x.description}
                  badges={x.wikiPages?.length ? [wikiBadge(x.wikiPages.length)] : []}
                  tag={fieldTag(x)}
                  actions={editButton(x)}
                />
              ))}
            </ul>
          )}
        </section>
      )}

      {visible("org") && (
        <section aria-label={t("group.org")}>
          {heading(t("group.org"))}
          {orgShown.length === 0 ? (
            !q && <p className="ps-muted">{t("noOrg")}</p>
          ) : (
            <ul className="tp-list">
              {orgShown.map((x) => (
                <Row
                  key={x.id}
                  id={x.id}
                  title={x.title}
                  desc={isOrg ? orgDesc(x) : x.description}
                  tag={fieldTag(x)}
                  inactive={hiddenSet.has(x.id)}
                  expanded={shown === x.id}
                  actions={
                    isOrg ? (
                      editButton(x)
                    ) : (
                      <>
                        {hideButton(x.id)}
                        {showButton(x.id)}
                      </>
                    )
                  }
                  details={
                    !isOrg &&
                    shown === x.id && (
                      <dl className="tp-details" id={`tp-details-${x.id}`}>
                        <dt>{t("instruction")}</dt>
                        <dd>
                          <pre>{x.system}</pre>
                        </dd>
                        {x.example && (
                          <>
                            <dt>{t("example")}</dt>
                            <dd>
                              <pre>{x.example}</pre>
                            </dd>
                          </>
                        )}
                      </dl>
                    )
                  }
                />
              ))}
            </ul>
          )}
        </section>
      )}

      {visible("standard") &&
        stdOrdered.map(([category, items]) => (
          <section key={category} aria-label={fill(t("group.standard"), { category })}>
            {heading(fill(t("group.standard"), { category }))}
            <ul className="tp-list">
              {items.map((d) => {
                const types = typesFor(d, typeCategories);
                const missing = typesWithoutTarget(d, types, fieldRoleRows, roleMapping);
                return (
                  <Row
                    key={d.id}
                    id={d.id}
                    title={d.title}
                    desc={d.description}
                    note={missing.length ? fill(t("unavailable"), { types: missing.join(", "), field: fieldTitle(d.target!) }) : undefined}
                    tag={d.target ? fieldTitle(d.target) : t("textOnly")}
                    inactive={hiddenSet.has(d.id)}
                    expanded={shown === d.id}
                    actions={
                      <>
                        <button type="button" className="tp-act" aria-describedby={`tp-title-${d.id}`} onClick={() => setDrawer({ kind: "copy", copy: copyOf(d) })}>
                          {t("copy")}
                        </button>
                        {hideButton(d.id)}
                        {showButton(d.id)}
                      </>
                    }
                    details={
                      shown === d.id && (
                        <dl className="tp-details" id={`tp-details-${d.id}`}>
                          <dt>{ts("std.applies")}</dt>
                          <dd>{appliesText(d, types)}</dd>
                          <dt>{ts("std.target")}</dt>
                          <dd>{targetText(d)}</dd>
                          <dt>{ts("std.format")}</dt>
                          <dd>{tf(`format.${d.format}`)}</dd>
                          <dt>{ts("std.variables")}</dt>
                          <dd>{d.variables.map((v) => `{{${v}}}`).join(", ")}</dd>
                          <dt>{ts("std.instruction")}</dt>
                          <dd>
                            <pre>{d.system}</pre>
                          </dd>
                          {d.example && (
                            <>
                              <dt>{ts("std.example")}</dt>
                              <dd>
                                <pre>{exampleText(d.example)}</pre>
                              </dd>
                            </>
                          )}
                          <dd className="ps-muted">{ts("std.readOnly")}</dd>
                        </dl>
                      )
                    }
                  />
                );
              })}
            </ul>
          </section>
        ))}

      {!isOrg && <p className="tp-foot-note">{t("pendingNote")}</p>}

      {drawer &&
        (props.scope === "org" ? (
          <TemplateDrawer scope="org" start={drawer} ops={props.ops} onClose={onDrawerClose} />
        ) : (
          <TemplateDrawer start={drawer} ops={props.ops} wikiEnabled={props.wikiEnabled} projectTypes={props.projectTypes} onClose={onDrawerClose} />
        ))}
    </div>
  );
}
