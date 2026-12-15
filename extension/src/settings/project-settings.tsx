import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { DocSourcesStatus, TypePair } from "@boardmate/shared";
import type { StoredPromptTemplate } from "../prompts/template-store";
import type { FieldRoleRow } from "../api/field-roles-client";
import { BrandHeader } from "../ui/BrandHeader";
import { fill, t } from "../i18n/en-settings";
import { saveChanged, totalChanges, type Persisters, type Section, type SettingsState } from "./drafts";
import { panelSummaries, type PanelId } from "./summaries";
import { lazyPanel } from "./lazy-panel";
import type { InsightsPanelProps } from "./InsightsPanel";
import type { GeneratorPanelProps } from "./GeneratorPanel";
import type { SourcesPanelProps } from "./SourcesPanel";
import type { FieldRolesPanelProps } from "./FieldRolesPanel";
import type { TemplatesPanelProps, TemplateOps } from "../prompts/TemplatesPanel";
import { PanelCard } from "./PanelCard";
import { StickySaveBar, type SaveStatus } from "./StickySaveBar";
import "./project-settings.css";

// Project settings on one page: header, Activation,
// five collapsible panels (an accordion: one open at a time, reflected in ?tab=) and a shared save bar. The shell holds the saved state and the draft; the panels'
// content is lazy code that loads the first time a panel is expanded.

const InsightsPanel = lazyPanel<InsightsPanelProps>(() => import("./InsightsPanel").then((m) => m.InsightsPanel));
const GeneratorPanel = lazyPanel<GeneratorPanelProps>(() => import("./GeneratorPanel").then((m) => m.GeneratorPanel));
const SourcesPanel = lazyPanel<SourcesPanelProps>(() => import("./SourcesPanel").then((m) => m.SourcesPanel));
const FieldRolesPanel = lazyPanel<FieldRolesPanelProps>(() => import("./FieldRolesPanel").then((m) => m.FieldRolesPanel));
const TemplatesPanel = lazyPanel<TemplatesPanelProps>(() => import("../prompts/TemplatesPanel").then((m) => m.TemplatesPanel));

export const PANELS: readonly PanelId[] = ["insights", "generator", "sources", "templates", "fields"];

/** `?tab=` (the hub's Prompt templates link) → panel. */
export function panelFromTab(tab: string | undefined): PanelId | undefined {
  const key = (tab ?? "").toLowerCase();
  const map: Record<string, PanelId> = {
    templates: "templates",
    "prompt-templates": "templates",
    insights: "insights",
    generator: "generator",
    sources: "sources",
    fields: "fields",
  };
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

export interface ProjectSettingsProps {
  /** `?tab=` from the host page's URL. */
  initialTab?: string;
  /** The open section → the host page's `?tab=` ("" when all are closed), so a reload or a shared link opens it again. */
  onTabChange?: (tab: string) => void;
  managedByOrg: boolean;
  /** The saved state when the page loaded. */
  saved: SettingsState;
  /** Saves a section to its document; used by the shared save bar. */
  persist: Persisters;
  discoveredTypePairs: TypePair[];
  /** Why a type may be missing from the pairs (untrusted; GeneratorPanel checks it). */
  backlog?: unknown;
  /** null = the status couldn't be read; then no status is shown. */
  docSourcesStatus: DocSourcesStatus | null;
  ownTemplates: StoredPromptTemplate[];
  orgTemplates: StoredPromptTemplate[];
  /** Type name → ADO category (the standard templates' types); missing = unknown. */
  typeCategories?: Readonly<Record<string, string>>;
  /** The field roles table (the types, their colors and the fields); null = couldn't be read. */
  loadFieldRoleRows: () => Promise<FieldRoleRow[] | null>;
  /** Called after a save that turned the project on: the project's state is read again. */
  onActivated?: () => void;
  sources: Pick<SourcesPanelProps, "loadRepos" | "loadFound">;
  templates: TemplateOps;
}

const PANEL_ICONS: Record<PanelId, ReactNode> = {
  insights: (
    <>
      <path d="M4 20L15 9" />
      <path d="M15 9l2-2 2 2-2 2z" />
      <path d="M9 4v3M7.5 5.5h3M19 13v3M17.5 14.5h3M20 4v2M19 5h2" />
    </>
  ),
  generator: (
    <>
      <rect x="4" y="3" width="10" height="6" rx="1" />
      <rect x="10" y="15" width="10" height="6" rx="1" />
      <path d="M9 9v9h1" />
    </>
  ),
  sources: (
    <>
      <path d="M5 4h10l4 4v12H5z" />
      <path d="M9 12h6M9 16h6" />
    </>
  ),
  templates: (
    <>
      <path d="M4 5h16v14H4z" />
      <path d="M8 9h8M8 13h5" />
    </>
  ),
  fields: (
    <>
      <path d="M4 5h16v14H4z" />
      <path d="M4 10h16M10 5v14" />
    </>
  ),
};

const SECTION_LABEL: Record<Section, () => string> = {
  enabled: () => t("section.enabled"),
  insights: () => t("panel.insights"),
  generator: () => t("panel.generator"),
  caps: () => t("panel.sources"),
  code: () => t("panel.sources"),
  roles: () => t("panel.fields"),
  hidden: () => t("section.hidden"),
};

export function ProjectSettings(props: ProjectSettingsProps) {
  const { managedByOrg, persist } = props;
  const [saved, setSaved] = useState(props.saved);
  const [draft, setDraft] = useState(props.saved);
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const savingRef = useRef(false);
  const initial = panelFromTab(props.initialTab);
  const [open, setOpen] = useState<PanelId | null>(initial ?? null);
  // A panel expanded once stays (hidden) when collapsed: the editor's draft and searches survive.
  const [mounted, setMounted] = useState<ReadonlySet<PanelId>>(() => new Set(initial ? [initial] : []));
  const [rows, setRows] = useState<FieldRoleRow[] | null | undefined>(undefined);
  const panelRefs = useRef<Partial<Record<PanelId, HTMLElement | null>>>({});

  // Read again when the project is turned on (a counter, so the effect reruns).
  const [activations, setActivations] = useState(0);
  useEffect(() => {
    let live = true;
    props.loadFieldRoleRows().then(
      (r) => live && setRows(r),
      () => live && setRows(null),
    );
    return () => {
      live = false;
    };
  }, [activations]);

  useEffect(() => {
    if (initial) panelRefs.current[initial]?.scrollIntoView?.({ block: "start" });
  }, []);

  const changes = totalChanges(saved, draft);
  // Warning when leaving the page with unsaved changes.
  useEffect(() => {
    if (changes === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changes > 0]);

  function update<K extends Section>(section: K, value: SettingsState[K]): void {
    setDraft((d) => ({ ...d, [section]: value }));
    // A change during a save in progress doesn't touch its state (the buttons stay disabled until it's done).
    if (!savingRef.current) setStatus({ kind: "idle" });
  }

  async function save(): Promise<void> {
    // A ref, not just state: a second save must never start from the same saved state (ADO's etag conflicts
    // and the later one would roll back what the first saved).
    if (savingRef.current) return;
    savingRef.current = true;
    setStatus({ kind: "saving" });
    const snapshot = draft;
    const out = await saveChanged(saved, snapshot, persist);
    savingRef.current = false;
    setSaved(out.saved);
    if (!saved.enabled && out.saved.enabled) {
      props.onActivated?.();
      setActivations((n) => n + 1);
    }
    if (out.failed.length === 0) {
      setStatus({ kind: "saved" });
      return;
    }
    const list = out.failed.map((f) => fill(t("save.failedPart"), { section: SECTION_LABEL[f.section](), error: f.error })).join(", ");
    const anySaved = totalChanges(out.saved, snapshot) < totalChanges(saved, snapshot);
    setStatus({ kind: "failed", text: fill(t(anySaved ? "save.failed" : "save.failedAll"), { list }) });
  }

  const types = rows === undefined ? undefined : rows === null ? null : rows.map((r) => r.type);
  const colors = useMemo(() => Object.fromEntries((rows ?? []).filter((r) => r.color).map((r) => [r.type, r.color!])), [rows]);
  const summaries = panelSummaries(draft, {
    discovered: props.discoveredTypePairs,
    ownTemplates: props.ownTemplates.length,
    orgTemplateIds: props.orgTemplates.map((x) => x.id),
    types,
  });
  // Turned on by the organization applies even when the project's own choice is off: the panels can then be changed as before.
  const active = managedByOrg || draft.enabled;

  // An accordion: opening a section closes the others.
  function toggle(id: PanelId): void {
    const next = open === id ? null : id;
    setOpen(next);
    setMounted((prev) => (prev.has(id) ? prev : new Set([...prev, id])));
    props.onTabChange?.(next ?? "");
    // The section above may have collapsed: keep the opened header in view.
    if (next) requestAnimationFrame(() => panelRefs.current[next]?.scrollIntoView?.({ block: "nearest" }));
  }

  function body(id: PanelId) {
    switch (id) {
      case "insights":
        return draft.insights ? (
          <InsightsPanel value={draft.insights} onChange={(v) => update("insights", v)} types={types} colors={colors} />
        ) : (
          <p className="chat-error" role="alert">{t("sum.loadFailed")}</p>
        );
      case "generator":
        return draft.generator ? (
          <GeneratorPanel value={draft.generator} onChange={(v) => update("generator", v)} discovered={props.discoveredTypePairs} colors={colors} backlog={props.backlog} />
        ) : (
          <p className="chat-error" role="alert">{t("sum.loadFailed")}</p>
        );
      case "sources":
        return (
          <SourcesPanel
            caps={draft.caps}
            onCaps={(v) => update("caps", v)}
            code={draft.code}
            onCode={(v) => update("code", v)}
            status={props.docSourcesStatus}
            {...props.sources}
          />
        );
      case "templates":
        return (
          <TemplatesPanel
            own={props.ownTemplates}
            org={props.orgTemplates}
            hidden={draft.hidden}
            onHidden={(v) => update("hidden", v)}
            typeCategories={props.typeCategories}
            wikiEnabled={draft.caps.wiki}
            projectTypes={types ?? undefined}
            fieldRoleRows={rows ?? undefined}
            roleMapping={draft.roles ?? undefined}
            ops={props.templates}
          />
        );
      case "fields":
        return draft.roles ? (
          <FieldRolesPanel rows={rows} mapping={draft.roles} onChange={(v) => update("roles", v)} colors={colors} />
        ) : (
          <p className="chat-error" role="alert">{t("sum.loadFailed")}</p>
        );
    }
  }

  return (
    <div className="ps-page">
      <div className="ps-top">
        <BrandHeader subtitle={t("intro")} />
      </div>
      <div className="ps-main">
        <section className="ps-card ps-activation" aria-labelledby="ps-activation-title">
          <div className="ps-activation-text">
            <h2 id="ps-activation-title">{t("activation.title")}</h2>
            <p>{t(active ? "activation.on" : "activation.off")}</p>
          </div>
          <button
            type="button"
            role="switch"
            className="ps-switch"
            aria-checked={draft.enabled}
            aria-label={t("activation.switch")}
            onClick={() => update("enabled", !draft.enabled)}
          >
            <span aria-hidden="true" />
          </button>
        </section>
        {managedByOrg && <p className="dt-note">{t("activation.org")}</p>}
        {!active && (
          <p className="ps-off-note" role="note">
            {t("activation.offNote")}
          </p>
        )}

        <div className={`ps-panels${active ? "" : " is-off"}`}>
          {PANELS.map((id) => {
            const s = summaries[id];
            return (
              <PanelCard
                key={id}
                id={id}
                icon={PANEL_ICONS[id]}
                title={t(`panel.${id}`)}
                summary={s.text}
                pill={s.pill}
                tone={s.tone}
                open={active && open === id}
                disabled={!active}
                mounted={mounted.has(id)}
                onToggle={() => toggle(id)}
                sectionRef={(el) => (panelRefs.current[id] = el)}
              >
                {body(id)}
              </PanelCard>
            );
          })}
        </div>
      </div>

      <StickySaveBar
        changes={changes}
        status={status}
        onUndo={() => {
          setDraft(saved);
          setStatus({ kind: "idle" });
        }}
        onSave={() => void save()}
      />
    </div>
  );
}
