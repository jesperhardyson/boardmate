import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  compareText,
  FIELD_PREFIX,
  FIXED_VARIABLES,
  MAX_TEMPLATE_TARGETS,
  MAX_TEMPLATE_WIKI_PAGES,
  MAX_VARIABLE_CHARS,
  TEMPLATE_FORMATS,
  templateVariables,
  type TemplateFormat,
} from "@boardmate/shared";
import type { StoredPromptTemplate } from "./template-store";
import { STANDARD_EDITOR_FIELDS, type ProjectField } from "../api/project-fields-client";
import type { WikiPageOption } from "../api/wiki-pages-client";
import { fill, t } from "../i18n/en-templates-panel";
import { t as tt, VARIABLE_HELP } from "../i18n/en-templates";
import { lazyPanel } from "../settings/lazy-panel";
import {
  CUSTOM,
  EXAMPLE_TARGET,
  emptyForm,
  formTools,
  groupFields,
  isTargetable,
  toggleIn,
  wikiTitleOf,
  type FormState,
  type StandardCopy,
} from "./template-form";
import type { OrgTemplateOps, TemplateOps } from "./TemplatesPanel";
import type { TemplateTrialProps } from "./TemplateTrial";
import type { OrgTemplateTrialProps } from "./OrgTemplateTrial";

// The edit drawer for the project's templates (lazy chunk), and for the organization's (`scope: "org"`: no row about
// the project context, no pinned wiki pages and Trial run in a chosen project). A drawer on the page instead of the host's panel: the draft stays
// in the page's memory, and the help shows in the drawer without closing it. role="dialog", focus trap, Escape.

export type DrawerStart =
  | { kind: "new" }
  | { kind: "example" }
  | { kind: "edit"; template: StoredPromptTemplate }
  | { kind: "copy"; copy: StandardCopy };

export interface OrgTemplateDrawerProps {
  scope: "org";
  start: DrawerStart;
  ops: OrgTemplateOps;
  onClose: (result?: "saved" | "deleted") => void;
}

export interface TemplateDrawerProps {
  scope?: "project";
  start: DrawerStart;
  ops: TemplateOps;
  /** Wiki under Boardmate's sources: off = no pages can be pinned. */
  wikiEnabled: boolean;
  projectTypes?: readonly string[];
  /** Closed: saved, deleted or canceled (undefined). */
  onClose: (result?: "saved" | "deleted") => void;
}

const TemplateTrial = lazyPanel<TemplateTrialProps>(() => import("./TemplateTrial").then((m) => m.TemplateTrial));
const OrgTemplateTrial = lazyPanel<OrgTemplateTrialProps>(() => import("./OrgTemplateTrial").then((m) => m.OrgTemplateTrial));

/** Instructions longer than this are followed worse by local models. */
const LONG_INSTRUCTION = 1000;
/** The variables shown before "+ N more". */
const FIRST_VARIABLES = ["title", "description", "acceptance_criteria", "parent", "children", "comments"] as const;
const MULTI = "__multi";
const REVIEW = "__review";
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function formFor(start: DrawerStart, fields: readonly ProjectField[]): FormState {
  const tools = formTools(fields);
  switch (start.kind) {
    case "edit":
      return tools.formOf(start.template);
    case "example":
      return {
        ...emptyForm(fields),
        title: tt("example.title"),
        description: tt("example.description"),
        system: tt("example.system"),
        example: tt("example.example"),
        format: "list",
        ...tools.targetState(EXAMPLE_TARGET),
      };
    case "copy": {
      const c = start.copy;
      return tools.withTarget({
        ...emptyForm(fields),
        title: fill(tt("standard.copyTitle"), { title: c.title }),
        description: c.description,
        system: c.system,
        example: c.example ?? "",
        format: c.format,
        types: c.types,
        ...tools.targetState(c.target ?? EXAMPLE_TARGET),
        ...(c.target ? {} : { copiedTextOnly: true }),
        ...(c.typesUnknown ? { copiedTypesUnknown: true } : {}),
      });
    }
    default:
      return emptyForm(fields);
  }
}

export function TemplateDrawer(props: TemplateDrawerProps | OrgTemplateDrawerProps) {
  const { start, onClose } = props;
  const isOrg = props.scope === "org";
  const projectTypes = props.scope === "org" ? undefined : props.projectTypes;
  const [fields, setFields] = useState<readonly ProjectField[]>(STANDARD_EDITOR_FIELDS);
  const [initial, setInitial] = useState(() => formFor(start, STANDARD_EDITOR_FIELDS));
  const [form, setForm] = useState(initial);
  const [context, setContext] = useState<string | undefined>(undefined);
  const [wikiPages, setWikiPages] = useState<readonly WikiPageOption[] | null | undefined>(undefined);
  const [helpOpen, setHelpOpen] = useState(false);
  const [moreVars, setMoreVars] = useState(false);
  const [confirm, setConfirm] = useState<"close" | "delete" | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const dialog = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const systemRef = useRef<HTMLTextAreaElement>(null);
  const caretRef = useRef<number | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const beforeConfirm = useRef<Element | null>(null);
  const opener = useRef<Element | null>(typeof document !== "undefined" ? document.activeElement : null);
  const tools = useMemo(() => formTools(fields), [fields]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    titleRef.current?.focus();
    let live = true;
    props.ops.loadFields().then(
      (loaded) => {
        if (!live || loaded.length === 0) return;
        setFields(loaded);
        // The form is rebuilt with the project's fields as long as nothing has changed (target fields like Custom.* are then found in the list).
        if (!dirtyRef.current) {
          const next = formFor(start, loaded);
          setInitial(next);
          setForm(next);
        }
      },
      () => {
        // the standard fields apply
      },
    );
    // The organization's templates have no project context of their own and no wiki pages to choose from.
    if (props.scope !== "org") {
      props.ops.loadProjectContext().then(
        (text) => live && setContext(text),
        () => live && setContext(""),
      );
      props.ops.loadWikiPages().then(
        (pages) => live && setWikiPages(pages),
        () => live && setWikiPages(null),
      );
    }
    const back = opener.current;
    return () => {
      live = false;
      // Focus back to the button that opened the drawer (if it no longer exists, the panel handles it).
      if (back instanceof HTMLElement && back.isConnected) back.focus();
    };
  }, []);

  useEffect(() => {
    const caret = caretRef.current;
    if (caret === null || !systemRef.current) return;
    caretRef.current = null;
    systemRef.current.focus();
    systemRef.current.setSelectionRange(caret, caret);
  });

  // The confirmation takes focus (alertdialog) and returns it when it closes.
  useEffect(() => {
    if (confirm) {
      beforeConfirm.current = document.activeElement;
      confirmRef.current?.focus();
    } else if (beforeConfirm.current instanceof HTMLElement && beforeConfirm.current.isConnected) {
      beforeConfirm.current.focus();
      beforeConfirm.current = null;
    }
  }, [confirm]);

  function requestClose(): void {
    if (dirty) setConfirm("close");
    else onClose();
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>): void {
    if (e.key === "Escape") {
      e.preventDefault();
      if (confirm) setConfirm(null);
      else requestClose();
      return;
    }
    if (e.key !== "Tab" || !dialog.current) return;
    const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest("[hidden]"));
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function insertVariable(name: string): void {
    const el = systemRef.current;
    const token = `{{${name}}}`;
    const start = el?.selectionStart ?? form.system.length;
    const end = el?.selectionEnd ?? start;
    caretRef.current = start + token.length;
    setForm({ ...form, system: form.system.slice(0, start) + token + form.system.slice(end) });
  }

  const isEdit = start.kind === "edit";
  const id = isEdit ? start.template.id : undefined;
  const draft = tools.templateOf(form, id ?? "trial-run");

  async function save(): Promise<void> {
    if (savingRef.current) return;
    const built = tools.templateOf(form, id ?? crypto.randomUUID());
    if (!built) return;
    // An edit carries the etag from the list read it started from, so a concurrent change is a conflict.
    const payload = isEdit && start.template.etag !== undefined ? { ...built, etag: start.template.etag } : built;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      if (isEdit) await props.ops.onUpdate(payload);
      else await props.ops.onCreate(payload);
      onClose("saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function remove(): Promise<void> {
    if (!id) return;
    setError(null);
    try {
      await props.ops.onDelete(id);
      onClose("deleted");
    } catch (e) {
      setConfirm(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const targetGroups = groupFields(fields.filter(isTargetable), { all: tt("editor.fieldsAll"), standard: tt("editor.fieldsStandard") });
  const writesTo = form.mode === "multi" ? MULTI : form.mode === "review" ? REVIEW : form.target;
  const formatLocked = tools.formatLocked(form);
  const customRefInvalid = form.target === CUSTOM && form.customRef.trim() !== "" && !tools.targetOf(form);
  const unknown = templateVariables(form.system, form.example).unknown;
  const typeChoices = [...new Set([...(projectTypes ?? []), ...fields.flatMap((f) => f.types), ...form.types])].sort(compareText);
  const varsShown = moreVars ? FIXED_VARIABLES : FIRST_VARIABLES;
  const hiddenVars = FIXED_VARIABLES.length - FIRST_VARIABLES.length;

  return (
    <div className="td-layer">
      <div className="td-backdrop" aria-hidden="true" onClick={requestClose} />
      <div ref={dialog} className="td-drawer" role="dialog" aria-modal="true" aria-labelledby="td-title" onKeyDown={onKeyDown}>
        <header className="td-head">
          <div>
            <h2 id="td-title">{t(isEdit ? "drawer.edit" : "drawer.new")}</h2>
            <p className="td-sub">
              {props.scope !== "org" && props.ops.projectName
                ? fill(t("drawer.subProject"), { project: props.ops.projectName })
                : isEdit
                  ? fill(t(isOrg ? "drawer.subEditOrg" : "drawer.subEdit"), { title: start.template.title })
                  : t(isOrg ? "drawer.subNewOrg" : "drawer.subNew")}
            </p>
          </div>
          <button type="button" className="td-x" aria-label={t("drawer.close")} onClick={requestClose}>
            ×
          </button>
        </header>

        <div className="td-body">
          {helpOpen && (
            <div className="td-help" id="td-help">
              <strong>{t("drawer.helpShow")}</strong>
              {(["drawer.help1", "drawer.help2", "drawer.help3", "drawer.help4", "drawer.help5", "drawer.help6"] as const).map((k) => (
                <p key={k}>{t(k)}</p>
              ))}
            </div>
          )}

          <div className="td-context">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              <path d="M4 6h16M4 12h10M4 18h7" />
            </svg>
            {props.scope === "org" ? (
              <span>{t("drawer.orgContext")}</span>
            ) : context === undefined ? (
              <span className="ps-muted">{t("drawer.contextLoading")}</span>
            ) : context.trim() ? (
              <span>
                {t("drawer.contextOn")} <strong>{fill(t("drawer.contextFilled"), { n: context.trim().length.toLocaleString() })}</strong>
                {props.ops.projectContextUrl && (
                  <>
                    {" · "}
                    <a href={props.ops.projectContextUrl} target="_blank" rel="noopener noreferrer">
                      {t("drawer.contextShow")} <span aria-hidden="true">↗</span>
                    </a>
                  </>
                )}
              </span>
            ) : props.ops.projectContextUrl ? (
              <a href={props.ops.projectContextUrl} target="_blank" rel="noopener noreferrer">
                {t("drawer.contextNone")} <span aria-hidden="true">↗</span>
              </a>
            ) : (
              <span>{t("drawer.contextNone")}</span>
            )}
          </div>

          <div className="td-row">
            <div className="dt-field">
              <label htmlFor="td-name">{t("drawer.name")}</label>
              <input id="td-name" ref={titleRef} value={form.title} onInput={(e) => setForm({ ...form, title: e.currentTarget.value })} />
            </div>
            <div className="dt-field">
              <label htmlFor="td-target">{t("drawer.writesTo")}</label>
              <select
                id="td-target"
                value={writesTo}
                onChange={(e) => {
                  const v = (e.currentTarget as HTMLSelectElement).value;
                  if (v === MULTI) setForm(tools.withMode(form, "multi"));
                  else if (v === REVIEW) setForm(tools.withMode(form, "review"));
                  // A chosen field makes the hint for copies of "text only" templates outdated.
                  else setForm(tools.withTarget({ ...tools.withMode(form, "single"), target: v, copiedTextOnly: false }));
                }}
              >
                {targetGroups.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.fields.map((f) => (
                      <option key={f.refName} value={f.refName}>
                        {f.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value={CUSTOM}>{tt("editor.customField")}</option>
                <option value={MULTI}>{t("drawer.multi")}</option>
                <option value={REVIEW}>{t("drawer.review")}</option>
              </select>
              {form.mode === "review" && <span className="dt-hint">{tt("editor.reviewHint")}</span>}
              {form.copiedTextOnly && <span className="dt-hint">{tt("standard.copyTextOnly")}</span>}
            </div>
          </div>

          {form.mode === "single" && form.target === CUSTOM && (
            <div className="dt-field">
              <label htmlFor="td-ref">{tt("editor.customRef")}</label>
              <input
                id="td-ref"
                value={form.customRef}
                placeholder="Custom.Risk"
                aria-invalid={customRefInvalid}
                onInput={(e) => setForm(tools.withTarget({ ...form, customRef: e.currentTarget.value }))}
              />
              {customRefInvalid && <span className="tmpl-warn">{tt("editor.customRefInvalid")}</span>}
              {tools.targetOf(form) && !tools.findField(tools.targetOf(form)) && <span className="dt-hint">{tt("editor.formatUnknown")}</span>}
            </div>
          )}

          {form.mode === "multi" && (
            <fieldset className="tmpl-checks">
              <legend>{tt("editor.targets")}</legend>
              {fields.filter(isTargetable).map((f) => {
                const checked = form.targets.includes(f.refName);
                return (
                  <label key={f.refName} className="tmpl-check">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!checked && form.targets.length >= MAX_TEMPLATE_TARGETS}
                      onChange={(e) => setForm({ ...form, targets: toggleIn(form.targets, f.refName, e.currentTarget.checked) })}
                    />
                    {f.name}
                  </label>
                );
              })}
              <span className="dt-hint">{tt("editor.targetsHint")}</span>
            </fieldset>
          )}

          <div className="dt-field">
            <div className="td-label-row">
              <label htmlFor="td-desc">{t("drawer.description")}</label>
              <span className="dt-hint" id="td-desc-hint">
                {t("drawer.descriptionHint")}
              </span>
            </div>
            <input id="td-desc" value={form.description} aria-describedby="td-desc-hint" onInput={(e) => setForm({ ...form, description: e.currentTarget.value })} />
          </div>

          <div className="dt-field">
            <div className="td-label-row">
              <label htmlFor="td-system">{t("drawer.instruction")}</label>
              <button type="button" className="btn-link" aria-expanded={helpOpen} aria-controls="td-help" onClick={() => setHelpOpen(!helpOpen)}>
                {t(helpOpen ? "drawer.helpHide" : "drawer.helpShow")}
              </button>
            </div>
            <textarea
              id="td-system"
              ref={systemRef}
              rows={5}
              value={form.system}
              aria-describedby="td-system-hint"
              onInput={(e) => setForm({ ...form, system: e.currentTarget.value })}
            />
            <span className="dt-hint" id="td-system-hint">
              {t("drawer.instructionHint")}
            </span>
            <span className={`tmpl-count${form.system.length > LONG_INSTRUCTION ? " tmpl-warn" : ""}`}>
              {fill(tt("editor.count"), { n: form.system.length })}
            </span>
            {form.system.length > LONG_INSTRUCTION && <span className="tmpl-warn">{tt("editor.countLong")}</span>}
            {unknown.length > 0 && (
              <span className="tmpl-warn">
                {fill(tt(unknown.length === 1 ? "editor.unknownOne" : "editor.unknownMany"), { list: unknown.map((u) => `{{${u}}}`).join(", ") })}
              </span>
            )}
          </div>

          <div className="td-vars" role="group" aria-labelledby="td-vars-label">
            <div className="td-var-row">
              <span id="td-vars-label">{t("drawer.insert")}</span>
              {varsShown.map((v) => (
                <button key={v} type="button" className="td-var" title={VARIABLE_HELP[v]} aria-label={fill(t("drawer.insertLabel"), { v: `{{${v}}}` })} onClick={() => insertVariable(v)}>
                  {v}
                </button>
              ))}
              <button type="button" className="td-var td-var-more" aria-expanded={moreVars} onClick={() => setMoreVars(!moreVars)}>
                {moreVars ? t("drawer.insertFewer") : fill(t("drawer.insertMore"), { n: hiddenVars })}
              </button>
            </div>
            {moreVars && (
              <select
                className="td-field-insert"
                aria-label={tt("editor.insertFields")}
                value=""
                onChange={(e) => {
                  const v = (e.currentTarget as HTMLSelectElement).value;
                  if (v) insertVariable(v);
                }}
              >
                <option value="">{tt("editor.insertFields")} …</option>
                {fields.map((f) => (
                  <option key={f.refName} value={`${FIELD_PREFIX}${f.refName}`}>
                    {`${f.name} — {{${FIELD_PREFIX}${f.refName}}}`}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="td-row">
            <div className="dt-field">
              <label htmlFor="td-format">{tt("editor.format")}</label>
              <select
                id="td-format"
                value={formatLocked && form.mode === "multi" ? "text" : form.format}
                disabled={formatLocked}
                onChange={(e) => setForm({ ...form, format: (e.currentTarget as HTMLSelectElement).value as TemplateFormat })}
              >
                {TEMPLATE_FORMATS.filter((f) => (f === "checklist") === (form.mode === "review")).map((f) => (
                  <option key={f} value={f}>
                    {tt(`format.${f}`)}
                  </option>
                ))}
              </select>
              {formatLocked && form.mode !== "review" && <span className="dt-hint">{tt("editor.formatLocked")}</span>}
            </div>
          </div>

          <div className="dt-field">
            <label htmlFor="td-example">{tt("editor.example")}</label>
            <textarea
              id="td-example"
              rows={3}
              maxLength={MAX_VARIABLE_CHARS}
              value={form.example}
              onInput={(e) => setForm({ ...form, example: e.currentTarget.value })}
            />
            <span className="dt-hint">{tt("editor.exampleHint")}</span>
          </div>

          <div className="td-types" role="group" aria-labelledby="td-types-label">
            <span className="td-label" id="td-types-label">
              {t("drawer.types")} <span className="td-label-hint">· {t("drawer.typesHint")}</span>
            </span>
            <div className="td-pills">
              <button type="button" className="ps-pair" aria-pressed={form.types.length === 0} onClick={() => setForm({ ...form, types: [] })}>
                {t("drawer.typesAll")}
              </button>
              {typeChoices.map((type) => {
                const on = form.types.includes(type);
                return (
                  <button key={type} type="button" className="ps-pair" aria-pressed={on} onClick={() => setForm({ ...form, types: toggleIn(form.types, type, !on) })}>
                    {on && <span aria-hidden="true">✓</span>}
                    {type}
                  </button>
                );
              })}
            </div>
            {form.copiedTypesUnknown && <span className="dt-hint">{tt("standard.copyTypes")}</span>}
          </div>

          {props.scope === "org" ? (
            <div className="td-wiki" role="group" aria-labelledby="td-wiki-label">
              <span className="td-label" id="td-wiki-label">
                {t("drawer.wiki")}
              </span>
              <p className="ps-muted">{t("drawer.wikiOrg")}</p>
            </div>
          ) : (
            <WikiPins
              pinned={form.wikiPages}
              pages={wikiPages}
              enabled={props.wikiEnabled}
              onChange={(wikiPages) => setForm({ ...form, wikiPages })}
            />
          )}

          {/* Try it (S6b): a tinted box; the result renders like a suggestion card. */}
          <section className="td-trial" aria-labelledby="td-trial-title">
            <h3 id="td-trial-title">{t("trial.title")}</h3>
            <p className="ps-muted">{t(isOrg ? "trial.hintOrg" : "trial.hint")}</p>
            {props.scope === "org" ? (
              <OrgTemplateTrial draft={draft} dirty={dirty || !isEdit} ops={props.ops} />
            ) : (
              <TemplateTrial draft={draft} dirty={dirty || !isEdit} context={context} ops={props.ops} />
            )}
          </section>

          {error && (
            <p className="chat-error" role="alert">
              {fill(t("drawer.error"), { msg: error })}
            </p>
          )}
        </div>

        {confirm && (
          <div className="td-confirm" role="alertdialog" aria-labelledby="td-confirm-text">
            <p id="td-confirm-text">
              {confirm === "close" ? t("drawer.dirtyConfirm") : fill(t(isOrg ? "drawer.deleteConfirmOrg" : "drawer.deleteConfirm"), { title: isEdit ? start.template.title : "" })}
            </p>
            <div className="btn-row">
              {confirm === "close" ? (
                <>
                  <button ref={confirmRef} type="button" className="btn-primary" onClick={() => onClose()}>
                    {t("drawer.dirtyYes")}
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => setConfirm(null)}>
                    {t("drawer.dirtyNo")}
                  </button>
                </>
              ) : (
                <>
                  <button ref={confirmRef} type="button" className="btn-primary" onClick={() => void remove()}>
                    {t("drawer.deleteYes")}
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => setConfirm(null)}>
                    {t("drawer.cancel")}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        <footer className="td-foot">
          {isEdit && (
            <button type="button" className="td-delete" onClick={() => setConfirm("delete")}>
              {t("drawer.delete")}
            </button>
          )}
          <span className="td-grow" />
          <button type="button" className="btn-ghost" onClick={requestClose}>
            {t("drawer.cancel")}
          </button>
          <button type="button" className="btn-primary" disabled={saving || !draft} onClick={() => void save()}>
            {saving ? t("drawer.saving") : t("drawer.save")}
          </button>
        </footer>
      </div>
    </div>
  );
}

interface WikiPinsProps {
  pinned: string[];
  /** undefined = loading, null = couldn't be fetched. */
  pages: readonly WikiPageOption[] | null | undefined;
  enabled: boolean;
  onChange: (pinned: string[]) => void;
}

/** Pinned wiki pages: one row per page (path, wiki, ×) and a searchable list (combobox) grouped by wiki. At most MAX_TEMPLATE_WIKI_PAGES. */
function WikiPins({ pinned, pages, enabled, onChange }: WikiPinsProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const full = pinned.length >= MAX_TEMPLATE_WIKI_PAGES;
  const disabled = !enabled || full || !pages;
  const q = query.trim().toLowerCase();
  const matches = (pages ?? []).filter((p) => !q || p.title.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)).slice(0, 50);
  const groups = new Map<string, WikiPageOption[]>();
  for (const p of matches) groups.set(p.wiki, [...(groups.get(p.wiki) ?? []), p]);
  const flat = [...groups.values()].flat();
  const pick = (p: WikiPageOption | undefined) => {
    if (!p || pinned.includes(p.ref)) return;
    onChange([...pinned, p.ref]);
    setQuery("");
    setOpen(false);
  };
  const optionId = (i: number) => `td-wiki-opt-${i}`;
  const parent = (path: string) => path.split("/").slice(0, -1).join("/") || "/";

  return (
    <div className="td-wiki" role="group" aria-labelledby="td-wiki-label">
      <span className="td-label" id="td-wiki-label">
        {t("drawer.wiki")}
      </span>
      <span className="dt-hint">{t("drawer.wikiHint")}</span>
      {pinned.length > 0 && (
        <ul className="td-pins">
          {pinned.map((ref) => {
            const page = pages?.find((p) => p.ref === ref);
            const title = page?.title ?? wikiTitleOf(ref);
            return (
              <li key={ref} className="td-pin">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path d="M6 3h9l3 3v15H6z" />
                </svg>
                <span className="td-pin-path">{page?.path ?? title}</span>
                {page && <span className="ps-muted">{page.wiki}</span>}
                <button type="button" aria-label={fill(tt("editor.wikiRemove"), { title })} onClick={() => onChange(pinned.filter((r) => r !== ref))}>
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!enabled ? (
        <p className="dt-note dt-warning">{t("drawer.wikiOff")}</p>
      ) : pages === undefined ? (
        <p className="ps-muted">{t("drawer.wikiLoading")}</p>
      ) : pages === null ? (
        <p className="tmpl-warn">{tt("editor.wikiUnavailable")}</p>
      ) : (
        <div className="td-combo">
          <input
            type="text"
            role="combobox"
            aria-label={t("drawer.wikiSearchLabel")}
            aria-expanded={open && !disabled}
            aria-controls="td-wiki-list"
            aria-autocomplete="list"
            aria-activedescendant={open && flat.length > 0 ? optionId(Math.min(active, flat.length - 1)) : undefined}
            placeholder={t("drawer.wikiSearch")}
            disabled={disabled}
            value={query}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onInput={(e) => {
              setQuery(e.currentTarget.value);
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setActive((a) => Math.min(a + 1, flat.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter" && open) {
                e.preventDefault();
                pick(flat[Math.min(active, flat.length - 1)]);
              } else if (e.key === "Escape" && open) {
                e.stopPropagation();
                setOpen(false);
              }
            }}
          />
          {open && !disabled && (
            <div className="td-listbox" id="td-wiki-list" role="listbox" aria-label={t("drawer.wiki")}>
              {flat.length === 0 && <p className="ps-muted">{t("drawer.wikiNone")}</p>}
              {[...groups].map(([wiki, list]) => (
                <div key={wiki} role="group" aria-label={wiki}>
                  <div className="td-listbox-group" aria-hidden="true">
                    {wiki}
                  </div>
                  {list.map((p) => {
                    const i = flat.indexOf(p);
                    const isPinned = pinned.includes(p.ref);
                    return (
                      <div
                        key={p.ref}
                        id={optionId(i)}
                        role="option"
                        aria-selected={isPinned}
                        aria-disabled={isPinned}
                        className={`td-option${i === active ? " is-active" : ""}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pick(p)}
                      >
                        <span>{p.title}</span>
                        <span className="ps-muted">{parent(p.path)}</span>
                        {isPinned && <span className="td-pinned">{t("drawer.wikiPinned")}</span>}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <span className="dt-hint">{full && enabled ? t("drawer.wikiFull") : t("drawer.wikiMax")}</span>
    </div>
  );
}
