import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { PersonRef, WorkItemRef, WorkItemTypeAppearance } from "@boardmate/shared";
import { safeIcon } from "./WorkItemChip";
import { t, fill } from "../i18n/en-chat-lazy";

/** A row in the list: the text that's inserted, and the work item or person it refers to (@me has no person). */
export interface MentionOption {
  insert: string;
  label: string;
  meta: string;
  item?: WorkItemRef;
  person?: PersonRef;
}

export interface MentionPopupProps {
  listId: string;
  label: string;
  trigger: "#" | "@";
  query: string;
  refs: ReadonlyMap<number, WorkItemRef>;
  /** The work item search in Azure DevOps (chat-local/local-suggest.ts); if missing, only the conversation's work items are shown. */
  suggest?: (q: string) => Promise<WorkItemRef[]>;
  /** The people search in Azure DevOps (chat-local/local-suggest.ts); if missing, only @me is shown. */
  suggestPeople?: (q: string) => Promise<PersonRef[]>;
  active: number;
  /** The project's type appearance (the ADO icon is shown on the # rows). */
  appearanceFor?: (type: string) => WorkItemTypeAppearance | undefined;
  onOptions: (options: MentionOption[]) => void;
  onPick: (option: MentionOption) => void;
}

const DEBOUNCE_MS = 200;
const MAX_OPTIONS = 8;
const ME_WORDS = ["me"];

/** ADO's type icon on a # row; without a valid icon, an empty spot of the same width. */
function TypeIcon({ icon }: { icon: string | null }) {
  return icon ? (
    <img className="mention-type-icon" src={icon} alt="" width={14} height={14} />
  ) : (
    <span className="mention-type-icon" aria-hidden="true" />
  );
}

export const optionId = (listId: string, index: number) => `${listId}-${index}`;

// Only the current project's work items (the search never suggests another project's).
const itemOption = (r: WorkItemRef): MentionOption => ({
  insert: `#${r.id} `,
  label: `#${r.id} ${r.title}`,
  meta: `${r.type} · ${r.state}`,
  item: r,
});
const personOption = (p: PersonRef): MentionOption => ({ insert: `@${p.displayName} `, label: `@${p.displayName}`, meta: p.uniqueName, person: p });

/**
 * The suggestion list for `#` (work items) and `@` (people), lazy part. The keys are driven
 * from the text box in ChatPanel; the list reports its rows with `onOptions`. Each
 * query gets a sequence number, so a slow old response never overwrites a newer one.
 */
export function MentionPopup({ listId, label, trigger, query, refs, suggest, suggestPeople, active, appearanceFor, onOptions, onPick }: MentionPopupProps) {
  // The search's response only applies to the query it was fetched for (key); otherwise the list is still searching.
  const [remote, setRemote] = useState<{ key: string; options: MentionOption[]; failed?: true }>({ key: "", options: [] });
  const seq = useRef(0);
  const search = trigger === "#" ? suggest : suggestPeople;
  const key = `${trigger}${query}`;
  const current = remote.key === key ? remote : null;

  useEffect(() => {
    const mine = ++seq.current;
    if (!search || !query) return;
    const timer = setTimeout(() => {
      (search as (q: string) => Promise<(WorkItemRef | PersonRef)[]>)(query).then(
        (found) => {
          if (mine !== seq.current) return;
          setRemote({ key, options: trigger === "#" ? (found as WorkItemRef[]).map(itemOption) : (found as PersonRef[]).map(personOption) });
        },
        // Error (or a lazy client that couldn't be loaded): the conversation's matches and a message.
        () => mine === seq.current && setRemote({ key, options: [], failed: true }),
      );
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trigger, query, suggest, suggestPeople]);

  const options = useMemo(() => {
    const found = current?.options ?? [];
    if (trigger === "#") {
      const items = mergeOptions(matchRefs(refs.values(), query), found.map((o) => o.item!));
      return items.map(itemOption);
    }
    const q = query.toLowerCase();
    const me: MentionOption[] = ME_WORDS.some((w) => w.startsWith(q)) ? [{ insert: "@me ", label: "@me", meta: t("chat.mentionMe") }] : [];
    return [...me, ...found].slice(0, MAX_OPTIONS);
  }, [trigger, refs, query, current]);

  useEffect(() => onOptions(options), [options]);

  // The row under the list (role=status): searching, error, no matches, or a hint before anything is typed.
  const status = !search
    ? null
    : !query
      ? trigger === "#" && options.length === 0 && t("chat.mentionHint")
      : !current
        ? t(trigger === "#" ? "chat.mentionSearchingItems" : "chat.mentionSearchingPeople")
        : current.failed
          ? t("chat.mentionFailed")
          : options.length === 0 && t("chat.mentionNone");

  if (options.length === 0 && !status) return null;
  return (
    <div className="mention-list">
      {options.length > 0 && (
        <ul id={listId} role="listbox" aria-label={label}>
          {options.map((o, i) => (
            <li
              key={`${o.label}\u0000${o.meta}`}
              id={optionId(listId, i)}
              role="option"
              aria-selected={i === active}
              className={`mention-option${i === active ? " is-active" : ""}`}
              // Focus stays in the text box.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(o)}
            >
              {o.item && <TypeIcon icon={safeIcon(appearanceFor?.(o.item.type)?.iconDataUri)} />}
              <span className="mention-title">{o.label}</span> <span className="mention-meta">{o.meta}</span>
            </li>
          ))}
        </ul>
      )}
      {status && (
        <p className="mention-status" role="status">
          {status}
        </p>
      )}
    </div>
  );
}

interface Ref {
  id: number;
  title: string;
}

/** Work items in the conversation that match the query: the ID starts with it or the title contains it. */
export function matchRefs<T extends Ref>(refs: Iterable<T>, query: string): T[] {
  const q = query.toLowerCase();
  return [...refs].filter((r) => !q || String(r.id).startsWith(q) || r.title.toLowerCase().includes(q));
}

/** The list's rows: the conversation's work items first, then the search's matches without duplicates, at most 8. */
export function mergeOptions<T extends Ref>(local: T[], remote: T[], max = 8): T[] {
  const seen = new Set<number>();
  const out: T[] = [];
  for (const r of [...local, ...remote]) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
    if (out.length === max) break;
  }
  return out;
}

/** Removes all `#id` (with a space before) from the text; punctuation after is kept. */
export function removeReference(text: string, id: number): string {
  // One space goes with it: the one after the ID, otherwise the one before (at punctuation or line end).
  return text.replace(new RegExp(`(^|\\s)#${id}\\b( ?)`, "g"), (_m, pre: string, post: string) =>
    post || pre !== " " ? pre : "",
  );
}

export interface MentionRefsProps {
  ids: number[];
  refs: ReadonlyMap<number, WorkItemRef>;
  people: PersonRef[];
  /** Removes `#id` or `@name` from the text. */
  onRemove: (ref: number | PersonRef) => void;
}

/** The "Referencing:" row above the input: one chip per known `#id` in the text, with ×. */
export function MentionRefs({ ids, refs, people, onRemove }: MentionRefsProps) {
  return (
    <div className="mention-refs" role="group" aria-label={t("chat.referencing")}>
      <span className="mention-refs-label" aria-hidden="true">
        {t("chat.referencing")}:
      </span>
      {ids.map((id) => (
        <span key={id} className="mention-chip">
          #{id} {refs.get(id)?.title}
          <button
            type="button"
            className="mention-chip-remove"
            aria-label={fill(t("chat.removeReference"), { id })}
            onClick={() => onRemove(id)}
          >
            ×
          </button>
        </span>
      ))}
      {people.map((p) => (
        <span key={p.uniqueName} className="mention-chip">
          @{p.displayName}
          <button
            type="button"
            className="mention-chip-remove"
            aria-label={fill(t("chat.removePerson"), { name: p.displayName })}
            onClick={() => onRemove(p)}
          >
            ×
          </button>
        </span>
      ))}
    </div>
  );
}

/** Removes all `@name` (with a space) from the text, like removeReference. */
export function removePerson(text: string, displayName: string): string {
  const esc = displayName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`(^|\\s)@${esc}(?![\\p{L}\\p{N}])( ?)`, "gu"), (_m, pre: string, post: string) =>
    post || pre !== " " ? pre : "",
  );
}
