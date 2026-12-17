import type { ComponentType, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AiProviderKind } from "@boardmate/shared/src/ai-provider";
import type { UiLanguage } from "@boardmate/shared/src/ui-language";
import { BrandHeader } from "../ui/BrandHeader";
import { PanelCard, type PillTone } from "../settings/PanelCard";
import { StickySaveBar, type SaveStatus } from "../settings/StickySaveBar";
import { lazyPanel } from "../settings/lazy-panel";
import { fill as fillSettings, t as ts } from "../i18n/en-settings";
import { fill, t } from "../i18n/en-org";
import type { AdoProject } from "../api/projects-client";
import type { StoredPromptTemplate } from "../prompts/template-store";
import type { OrgTemplateOps, OrgTemplatesPanelProps, TemplateWriteOps } from "../prompts/TemplatesPanel";
import { ProjectPicker } from "./ProjectPicker";
import type { ProjectOverviewProps } from "./ProjectOverview";
import type { ConnectionPanelProps } from "../ai-connection/ConnectionPanel";
import { hostOf } from "../ai-connection/connection";
import type { SetupChecklistProps } from "./SetupChecklist";
import type { EnvironmentCardProps } from "./EnvironmentCard";
import type { EnvironmentReport } from "./environment-check";
import { setupSteps, type SetupInput } from "./setup-checklist";
import { activeFor, hiddenCounts, scopeChanges, shortSummary, type OrgMode, type OrgScope, type Overview } from "./org-overview";
import "../settings/project-settings.css";
import "./org-settings.css";

// The organization's settings on one page: header, the Environment card, the setup checklist until it is set up,
// and the collapsible panels like on the project's page. The shell holds the scope draft and the save bar; the AI
// connection, the project overview and the templates are lazy code that loads the first time the panel expands.

const ProjectOverview = lazyPanel<ProjectOverviewProps>(() => import("./ProjectOverview").then((m) => m.ProjectOverview));
const TemplatesPanel = lazyPanel<OrgTemplatesPanelProps>(() => import("../prompts/TemplatesPanel").then((m) => m.TemplatesPanel));
// The AI connection: a shared key for everyone, or each person's own (the browser talks to the AI service directly).
const ConnectionPanel = lazyPanel<ConnectionPanelProps>(() => import("../ai-connection/ConnectionPanel").then((m) => m.ConnectionPanel));

// The setup checklist is lazy too: once the organization is set up, the startup script never loads it.
const loadChecklist = () => import("./SetupChecklist").then((m) => m.SetupChecklist);
// The Environment card is lazy as well; the probes themselves come through props.loadEnvironment (also lazy).
const loadEnvironmentCard = () => import("./EnvironmentCard").then((m) => m.EnvironmentCard);

/** What the page shows when the probes couldn't even start (e.g. their code failed to load): unknown, never ok. */
const NOT_LOADED: EnvironmentReport = {
  reach: { state: "unknown", reason: "notLoaded" },
  search: { state: "unknown", reason: "notLoaded" },
  analytics: { state: "unknown", reason: "notLoaded" },
};

export type OrgPanelId = "ai" | "scope" | "overview" | "templates" | "language";

/** Each language in its own name, the same in every language, so anyone can find theirs. */
const LANGUAGE_NAMES: Record<UiLanguage, string> = { en: "English", sv: "Svenska" };

/** `?tab=` → panel. The page had no deep links; the common names expand the right panel. */
export function orgPanelFromTab(tab: string | undefined): OrgPanelId | undefined {
  const map: Record<string, OrgPanelId> = {
    ai: "ai",
    "ai-provider": "ai",
    settings: "scope",
    scope: "scope",
    projects: "scope",
    overview: "overview",
    templates: "templates",
    "prompt-templates": "templates",
    language: "language",
  };
  const key = (tab ?? "").toLowerCase();
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

export interface CollectionSettingsProps {
  /** `?tab=` from the host page URL. */
  initialTab?: string;
  /** The organization document's scope when the page loaded. */
  savedScope: OrgScope;
  /** Whether the scope has ever been saved (the organization document has it); the checklist's step 2. */
  scopeChosen?: boolean;
  onSaveScope: (scope: OrgScope) => Promise<void>;
  /** The organization's language when the page loaded. */
  savedLanguage: UiLanguage;
  onSaveLanguage: (language: UiLanguage) => Promise<void>;
  availableProjects: AdoProject[];
  /** The projects' own settings (the project overview). */
  loadOverview: () => Promise<Overview>;
  /** The project's Boardmate settings; undefined = no link. */
  projectLink: (projectName: string) => string | undefined;
  orgTemplates: StoredPromptTemplate[];
  templateOps: TemplateWriteOps;
  /** Trial run in a project. */
  trialFor: OrgTemplateOps["trialFor"];
  /** What the AI connection panel reads and writes (Extension Data: the shared key, and this user's own). */
  connectionStore: ConnectionPanelProps["store"];
  /** The AI connection's summary: the shared setting, and whether this user has a key of their own. */
  loadAiSetup: () => Promise<AiSetup>;
  /** Services (an organization) or Server (a collection), and its name; decides the page's wording. */
  environment: { kind: "services" | "server"; name: string };
  /** Probes the collection, Search and Analytics; called once when the page mounts. */
  loadEnvironment: () => Promise<EnvironmentReport>;
}

/** The shared connection (provider, model, address and whether it has a key; never the key) and whether this user has
 * a personal key. */
export interface AiSetup {
  shared: { provider: AiProviderKind; model: string; hasKey: boolean; baseUrl: string } | null;
  personal: boolean;
}

const ICONS: Record<OrgPanelId, ReactNode> = {
  ai: (
    <>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
      <path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />
    </>
  ),
  scope: (
    <>
      <rect x="3" y="4" width="7" height="7" rx="1" />
      <rect x="14" y="4" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 17.5h7M17.5 14v7" />
    </>
  ),
  overview: (
    <>
      <path d="M4 5h16v14H4z" />
      <path d="M4 10h16M10 5v14" />
    </>
  ),
  templates: (
    <>
      <path d="M4 5h16v14H4z" />
      <path d="M8 9h8M8 13h5" />
    </>
  ),
  language: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
    </>
  ),
};

/** Where shared content goes: the provider, or for the organization's own server its host. */
function aiTarget(shared: NonNullable<AiSetup["shared"]>): string {
  return shared.provider === "openai-compatible" ? hostOf(shared.baseUrl) : t(`sum.aiKind.${shared.provider}`);
}

type Loaded<T> = { state: "loading" } | { state: "ok"; value: T } | { state: "failed"; error: string };

const errorOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function CollectionSettings(props: CollectionSettingsProps) {
  const { availableProjects } = props;
  const [saved, setSaved] = useState(props.savedScope);
  const [draft, setDraft] = useState(props.savedScope);
  const [savedLanguage, setSavedLanguage] = useState(props.savedLanguage);
  const [language, setLanguage] = useState(props.savedLanguage);
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const savingRef = useRef(false);
  const initial = orgPanelFromTab(props.initialTab);
  const [open, setOpen] = useState<ReadonlySet<OrgPanelId>>(() => new Set(initial ? [initial] : []));
  const [mounted, setMounted] = useState<ReadonlySet<OrgPanelId>>(open);
  const [overview, setOverview] = useState<Loaded<Overview>>({ state: "loading" });
  const [ai, setAi] = useState<Loaded<AiSetup>>({ state: "loading" });
  const panelRefs = useRef<Partial<Record<OrgPanelId, HTMLElement | null>>>({});
  const [scopeChosen, setScopeChosen] = useState(props.scopeChosen ?? false);
  const [Checklist, setChecklist] = useState<ComponentType<SetupChecklistProps> | null>(null);
  const [EnvCard, setEnvCard] = useState<ComponentType<EnvironmentCardProps> | null>(null);
  const [envReport, setEnvReport] = useState<EnvironmentReport | undefined>(undefined);
  const envRef = useRef<HTMLElement | null>(null);
  const { kind } = props.environment;
  /** "organization" or "collection", and capitalized for the badge and titles. */
  const scopeWords = { scope: t(`scope.${kind}`), Scope: t(`badge.${kind}`) };
  // Shared with Trial run's project list, so the overview is read only once.
  const overviewPromise = useMemo(() => props.loadOverview(), []);

  useEffect(() => {
    let live = true;
    overviewPromise.then(
      (value) => live && setOverview({ state: "ok", value }),
      (e: unknown) => live && setOverview({ state: "failed", error: errorOf(e) }),
    );
    return () => {
      live = false;
    };
  }, []);

  // The AI summary and the setup checklist: read at load and again after the AI connection panel saves or removes.
  // Only the latest read counts.
  const aiRead = useRef(0);
  const reloadAi = (): void => {
    const n = ++aiRead.current;
    props.loadAiSetup().then(
      (value) => n === aiRead.current && setAi({ state: "ok", value }),
      (e: unknown) => n === aiRead.current && setAi({ state: "failed", error: errorOf(e) }),
    );
  };
  useEffect(() => {
    reloadAi();
    return () => {
      aiRead.current++;
    };
  }, []);

  // The environment probes and the card's code: once, at load. A failed load only leaves the card out (its code) or
  // shows the rows as couldn't be checked (the probes).
  useEffect(() => {
    let live = true;
    props.loadEnvironment().then(
      (r) => live && setEnvReport(r),
      () => live && setEnvReport(NOT_LOADED),
    );
    loadEnvironmentCard().then(
      (c) => live && setEnvCard(() => c),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (initial) panelRefs.current[initial]?.scrollIntoView?.({ block: "start" });
  }, []);

  const scopeChanged = scopeChanges(saved, draft);
  const changes = scopeChanged + (language === savedLanguage ? 0 : 1);
  useEffect(() => {
    if (changes === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changes > 0]);

  function update(next: OrgScope): void {
    setDraft(next);
    if (!savingRef.current) setStatus({ kind: "idle" });
  }

  async function save(): Promise<void> {
    if (savingRef.current) return;
    savingRef.current = true;
    setStatus({ kind: "saving" });
    // Only the parts that changed are written; a part that fails keeps its draft, the others are saved.
    const failed: string[] = [];
    const failedPart = (id: OrgPanelId, e: unknown) =>
      failed.push(fillSettings(ts("save.failedPart"), { section: fill(t(`panel.${id}`), scopeWords), error: errorOf(e) }));
    if (scopeChanged > 0) {
      // Selected with no projects is saved as "Projects decide" (that's also how the document reads back).
      const snapshot: OrgScope = draft.mode === "selected" && draft.projects.length === 0 ? { mode: "off", projects: [] } : draft;
      try {
        await props.onSaveScope(snapshot);
        setSaved(snapshot);
        setScopeChosen(true);
        if (snapshot !== draft) setDraft(snapshot);
      } catch (e) {
        failedPart("scope", e);
      }
    }
    if (language !== savedLanguage) {
      const chosen = language;
      try {
        await props.onSaveLanguage(chosen);
        setSavedLanguage(chosen);
      } catch (e) {
        failedPart("language", e);
      }
    }
    const tried = (scopeChanged > 0 ? 1 : 0) + (language !== savedLanguage ? 1 : 0);
    const list = failed.join(", ");
    setStatus(
      failed.length === 0
        ? { kind: "saved" }
        : { kind: "failed", text: fillSettings(ts(failed.length === tried ? "save.failedAll" : "save.failed"), { list }) },
    );
    savingRef.current = false;
  }

  function toggle(id: OrgPanelId): void {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setMounted((prev) => (prev.has(id) ? prev : new Set([...prev, id])));
  }

  /** The checklist's environment step: moves to the Environment card. */
  function openEnvironment(): void {
    requestAnimationFrame(() => {
      envRef.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
      envRef.current?.focus({ preventScroll: true });
    });
  }

  /** A checklist step: expands its section (never collapses it) and moves there. */
  function openSection(id: OrgPanelId): void {
    setOpen((prev) => (prev.has(id) ? prev : new Set([...prev, id])));
    setMounted((prev) => (prev.has(id) ? prev : new Set([...prev, id])));
    requestAnimationFrame(() => {
      panelRefs.current[id]?.scrollIntoView?.({ block: "start", behavior: "smooth" });
      document.getElementById(`ps-head-${id}`)?.focus({ preventScroll: true });
    });
  }

  const ov = overview.state === "ok" ? overview.value : undefined;
  const rowsById = useMemo(() => new Map((ov?.rows ?? []).map((r) => [r.id, r])), [ov]);
  const hiddenIn = useMemo(() => (ov ? hiddenCounts(ov) : undefined), [ov]);

  const templateOps = useMemo<OrgTemplateOps>(
    () => ({
      ...props.templateOps,
      trialFor: props.trialFor,
      // Projects where Boardmate is on according to the SAVED state (the run refuses otherwise). The organization's choice
      // decides first; the overview only removes projects it knows are off. Projects outside the overview (the cap) or
      // with unreadable documents are offered, and without the overview all are offered: the run checks anyway.
      trialProjects: async () => {
        if (saved.mode === "all") return availableProjects;
        const byOrg = new Set(saved.mode === "selected" ? saved.projects : []);
        const rows = await overviewPromise.then((o) => new Map(o.rows.map((r) => [r.id, r])), () => null);
        if (!rows) return availableProjects;
        return availableProjects.filter((p) => {
          const row = rows.get(p.id);
          return byOrg.has(p.id) || !row || !row.facts || row.facts.projectEnabled;
        });
      },
    }),
    [props.templateOps, props.trialFor, overviewPromise, saved, availableProjects],
  );

  // ---- the summaries: a status from one vocabulary, the details in the summary line ----
  type Summary = { text: string; pill: string; tone: PillTone };
  const ok = (text: string, pill: string): Summary => ({ text, pill, tone: "ok" });
  const neutral = (text: string, pill: string): Summary => ({ text, pill, tone: "neutral" });
  const attention = (text: string): Summary => ({ text, pill: t("pill.attention"), tone: "attention" });
  const onOff = (text: string, on: boolean): Summary => (on ? ok(text, t("pill.on")) : neutral(text, t("pill.off")));

  const knownIds = new Set(availableProjects.map((p) => p.id));
  const selectedCount = draft.projects.filter((id) => knownIds.size === 0 || knownIds.has(id)).length;
  const selfEnabled = ov ? ov.rows.filter((r) => r.facts?.projectEnabled).length : 0;
  const scopeSummary: Summary =
    draft.mode === "all"
      ? onOff(fill(t("sum.scopeAll"), scopeWords), true)
      : draft.mode === "selected"
        ? onOff(fill(t("sum.scopeSelected"), { ...scopeWords, n: selectedCount, total: availableProjects.length }), selectedCount > 0)
        : onOff(ov ? fill(t("sum.scopeOff"), { n: selfEnabled }) : t("sum.scopeOffUnknown"), selfEnabled > 0);
  const overviewSummary: Summary =
    overview.state === "ok"
      ? neutral(t("sum.overview"), overview.value.total === 1 ? t("pill.overviewOne") : fill(t("pill.overview"), { n: overview.value.total }))
      : overview.state === "failed"
        ? neutral(t("sum.overviewFailed"), t("pill.unknown"))
        : neutral(t("sum.overviewLoading"), "…");
  const n = props.orgTemplates.length;
  const templatesSummary = onOff(n === 0 ? t("sum.templatesNone") : n === 1 ? t("sum.templatesOne") : fill(t("sum.templates"), { n }), n > 0);
  const aiSummary: Summary =
    ai.state === "ok"
      ? ai.value.shared
        ? ok(fill(t(ai.value.shared.hasKey ? "sum.aiShared" : "sum.aiSharedNoKey"), { provider: aiTarget(ai.value.shared), model: ai.value.shared.model }), t("pill.aiOn"))
        : ai.value.personal
          ? neutral(t("sum.aiPersonal"), t("pill.aiOwn"))
          : attention(t("sum.aiNone"))
      : ai.state === "failed"
        ? neutral(t("sum.aiFailed"), t("pill.unknown"))
        : neutral(t("sum.aiLoading"), "…");

  // ---- the setup checklist: from the saved state the page already reads ----
  const aiStep: SetupInput["ai"] = ai.state !== "ok" ? "unknown" : ai.value.shared || ai.value.personal ? "connected" : "missing";
  const setup = setupSteps({
    ai: aiStep,
    // Chosen once (saved), or in use: All/Selected saved, or projects that turned it on themselves.
    scope: scopeChosen || saved.mode !== "off" || selfEnabled > 0,
    // The same rule as environment-check's allOk, which the shell can't import without loading the probes' code.
    environment: envReport ? Object.values(envReport).every((r) => r.state === "ok") : "unknown",
  });
  useEffect(() => {
    if (!setup.show || Checklist) return;
    let live = true;
    // A failed load only leaves the checklist out: every step is a section on the page anyway.
    loadChecklist().then(
      (c) => live && setChecklist(() => c),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [setup.show]);
  const panels: OrgPanelId[] = ["ai", "scope", "overview", "templates", "language"];
  const languageSummary = neutral(t("sum.language"), LANGUAGE_NAMES[language]);
  const summaries = { ai: aiSummary, scope: scopeSummary, overview: overviewSummary, templates: templatesSummary, language: languageSummary };

  const choice = (value: OrgMode) => (
    <label className={`org-choice${draft.mode === value ? " is-on" : ""}`}>
      <span className="org-choice-head">
        <input type="radio" name="org-mode" checked={draft.mode === value} onChange={() => update({ ...draft, mode: value })} />
        <strong>{t(`scope.${value}`)}</strong>
      </span>
      <span className="org-choice-desc">{fill(t(`scope.${value}Desc`), scopeWords)}</span>
    </label>
  );

  function body(id: OrgPanelId) {
    switch (id) {
      case "ai":
        return <ConnectionPanel store={props.connectionStore} onSaved={reloadAi} />;
      case "scope":
        return (
          <div className="ps-stack">
            <fieldset className="org-choices">
              <legend className="sr-only">{t("scope.choices")}</legend>
              {choice("off")}
              {choice("all")}
              {choice("selected")}
            </fieldset>
            {draft.mode === "selected" && (
              <ProjectPicker
                scopeWord={scopeWords.scope}
                projects={availableProjects}
                selectedIds={draft.projects}
                onChange={(projects) => update({ ...draft, projects })}
                summaryFor={(pid) => {
                  const row = rowsById.get(pid);
                  return row ? shortSummary(row, activeFor(draft, row)) : undefined;
                }}
              />
            )}
          </div>
        );
      case "overview":
        return (
          <ProjectOverview
            scopeWord={scopeWords.scope}
            overview={overview.state === "ok" ? overview.value : overview.state === "failed" ? null : undefined}
            error={overview.state === "failed" ? overview.error : undefined}
            scope={draft}
            projectLink={props.projectLink}
          />
        );
      case "templates":
        return <TemplatesPanel scope="org" org={props.orgTemplates} ops={templateOps} hiddenIn={hiddenIn} />;
      case "language":
        return (
          <div className="ps-stack">
            <label className="ps-setting ps-setting-select">
              <span>{fill(t("org.language"), scopeWords)}</span>
              <select
                value={language}
                aria-describedby="org-language-hint"
                onChange={(e) => {
                  setLanguage(e.currentTarget.value === "sv" ? "sv" : "en");
                  if (!savingRef.current) setStatus({ kind: "idle" });
                }}
              >
                {(Object.keys(LANGUAGE_NAMES) as UiLanguage[]).map((l) => (
                  <option key={l} value={l} lang={l}>
                    {LANGUAGE_NAMES[l]}
                  </option>
                ))}
              </select>
            </label>
            <p id="org-language-hint" className="ps-desc">
              {fill(t("org.languageHint"), scopeWords)}
            </p>
          </div>
        );
    }
  }

  return (
    <div className="ps-page">
      <div className="ps-top">
        <BrandHeader subtitle={fill(t("intro"), scopeWords)} badge={scopeWords.Scope} />
      </div>
      <div className="ps-main">
        {EnvCard && (
          <EnvCard environment={props.environment} report={envReport} sectionRef={(el) => (envRef.current = el)} />
        )}
        {setup.show && Checklist && (
          <Checklist state={setup} onOpen={(step) => (step === 2 ? openEnvironment() : openSection((["ai", "scope"] as const)[step]))} />
        )}
        <div className="ps-panels">
          {panels.map((id) => {
            const s = summaries[id];
            return (
              <PanelCard
                key={id}
                id={id}
                icon={ICONS[id]}
                title={fill(t(`panel.${id}`), scopeWords)}
                summary={s.text}
                pill={s.pill}
                tone={s.tone}
                open={open.has(id)}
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
          setLanguage(savedLanguage);
          setStatus({ kind: "idle" });
        }}
        onSave={() => void save()}
      />
    </div>
  );
}
