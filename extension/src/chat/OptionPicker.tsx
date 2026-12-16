import { useEffect, useId, useMemo, useRef, useState } from "preact/hooks";
import type { PickerOption } from "./path-options";
import { fill, t } from "../i18n/en-picker";
import "./picker.css";

/** The list shows this many rows; the rest are reached by typing. */
export const PICKER_MAX_ROWS = 50;
/** Up to this many values (without a free value) are shown as buttons instead of a list. */
export const CHOICE_BUTTONS_MAX = 6;

const textOf = (o: PickerOption) => o.label ?? o.value;

/** The visible options in runs of the same group: a run with a group gets its heading, one without has none. */
function segments(visible: readonly PickerOption[]): { header: string | null; rows: { o: PickerOption; i: number }[] }[] {
  const out: { header: string | null; rows: { o: PickerOption; i: number }[] }[] = [];
  visible.forEach((o, i) => {
    if (i === 0 || o.group !== visible[i - 1]!.group) out.push({ header: o.group || null, rows: [] });
    out[out.length - 1]!.rows.push({ o, i });
  });
  return out;
}

export interface OptionPickerProps {
  label: string;
  /** ID of a visible label that gives the name (aria-labelledby); otherwise aria-label={label}. */
  labelledBy?: string;
  /** null = nothing selected (the field is empty and every choice is sent, even an empty value). */
  value: string | null;
  placeholder?: string;
  options: readonly PickerOption[];
  onChange: (value: string) => void;
  /** A custom value may be typed (Enter or when the field is left). */
  allowFree?: boolean;
  disabled?: boolean;
  /** Shown under the field, e.g. that the path doesn't exist in the project. */
  warning?: string;
}

/**
 * Searchable combobox (ARIA 1.2, combobox with listbox). Filters on a substring of
 * the whole value, case-insensitive, and shows at most PICKER_MAX_ROWS rows.
 * Escape only closes the list; without allowFree the text is restored when the field is left.
 */
export function OptionPicker({ label, labelledBy, value, placeholder, options, onChange, allowFree, disabled, warning }: OptionPickerProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // null = the user isn't typing; the field then shows the selected value.
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);

  const q = query?.trim().toLowerCase() ?? "";
  const matches = useMemo(
    () => (q ? options.filter((o) => textOf(o).toLowerCase().includes(q) || o.value.toLowerCase().includes(q)) : options),
    [options, q],
  );
  const visible = matches.slice(0, PICKER_MAX_ROWS);
  const selected = options.find((o) => o.value === value);
  const shown = query ?? (value === null ? "" : selected ? textOf(selected) : value);

  // The highlighted row is kept visible when the arrows move it.
  useEffect(() => {
    if (open && active >= 0) document.getElementById(optionId(active))?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  function openList(): void {
    setOpen(true);
    setActive(Math.max(0, visible.findIndex((o) => o.value === value)));
  }

  function close(): void {
    setOpen(false);
    setQuery(null);
    setActive(-1);
  }

  function choose(next: string): void {
    close();
    if (next !== value) onChange(next);
  }

  /** An option whose value or label is exactly the text (case-insensitive). */
  function exact(text: string): PickerOption | undefined {
    const want = text.trim().toLowerCase();
    return options.find((o) => o.value.toLowerCase() === want || textOf(o).toLowerCase() === want);
  }

  function onKeyDown(e: { key: string; preventDefault(): void }): void {
    const last = visible.length - 1;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!open) openList();
        else setActive((i) => Math.min(i + 1, last));
        return;
      case "ArrowUp":
        e.preventDefault();
        if (open) setActive((i) => Math.max(i - 1, 0));
        return;
      case "Home":
      case "End":
        if (!open) return;
        e.preventDefault();
        setActive(e.key === "Home" ? 0 : last);
        return;
      case "Enter":
        if (!open && query === null) return;
        e.preventDefault();
        // An emptied field gives an empty value; otherwise the top (highlighted) match, and
        // free text only when the list has no matches.
        if (allowFree && query !== null && query.trim() === "") choose("");
        else if (active >= 0 && visible[active]) choose(visible[active].value);
        else if (allowFree && query !== null) choose(query.trim());
        else close();
        return;
      case "Escape":
        if (!open && query === null) return;
        e.preventDefault();
        close();
        return;
    }
  }

  /** Leaving the field only enters a text that exactly matches an option;
   * filter text ("sprint 5") is never entered by mistake. Free text requires Enter. */
  function onBlur(): void {
    const hit = query !== null ? exact(query) : undefined;
    if (hit) choose(hit.value);
    else close();
  }

  const listId = `${id}-list`;
  const optionId = (i: number) => `${id}-opt-${i}`;
  const warningId = `${id}-warning`;

  return (
    <div className="picker">
      <input
        ref={inputRef}
        role="combobox"
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 && visible[active] ? optionId(active) : undefined}
        aria-describedby={warning ? warningId : undefined}
        aria-invalid={warning ? true : undefined}
        placeholder={placeholder}
        disabled={disabled}
        value={shown}
        onInput={(e) => {
          setQuery(e.currentTarget.value);
          setOpen(true);
          setActive(0);
        }}
        onMouseDown={() => !open && !disabled && openList()}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
      {open && (
        // Clicks in the popup (headings, scrollbar) must not take focus from the field.
        <div className="picker-popup" onMouseDown={(e) => e.preventDefault()}>
          <ul id={listId} role="listbox" aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} className="picker-list">
            {segments(visible).map((seg, si) => {
              const rows = seg.rows.map(({ o, i }) => (
                <li
                  // By position: the same value can be in two groups (the current sprint and All).
                  key={`o-${i}`}
                  id={optionId(i)}
                  role="option"
                  aria-selected={o.value === value}
                  className={`picker-option${i === active ? " is-active" : ""}`}
                  // mousedown, not click: otherwise the field loses focus and closes the list first.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(o.value);
                  }}
                >
                  {textOf(o)}
                </li>
              ));
              if (!seg.header) return rows;
              // A heading names its group (role=group in the listbox); the visible heading isn't read twice.
              return (
                <li key={`g-${si}`} role="group" aria-label={seg.header} className="picker-grouped">
                  <div className="picker-group" aria-hidden="true">
                    {seg.header}
                  </div>
                  <ul role="none" className="picker-sublist">
                    {rows}
                  </ul>
                </li>
              );
            })}
          </ul>
          {visible.length === 0 && <p className="picker-note">{t("picker.empty")}</p>}
          {matches.length > visible.length && (
            <p className="picker-note">{fill(t("picker.more"), { n: matches.length - visible.length })}</p>
          )}
        </div>
      )}
      {warning && (
        <p id={warningId} className="picker-warning">
          {warning}
        </p>
      )}
    </div>
  );
}

export interface ChoiceButtonsProps {
  label: string;
  value: string;
  options: readonly PickerOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
}

/** Few values as buttons (radio group): the arrows move the selection, Tab skips past the group. */
export function ChoiceButtons({ label, value, options, onChange, disabled }: ChoiceButtonsProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = options.findIndex((o) => o.value === value);

  function move(from: number, step: number): void {
    const next = (from + step + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-label={label} className="choice-buttons">
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={i === (current >= 0 ? current : 0) ? 0 : -1}
          disabled={disabled}
          className={`choice-button${o.value === value ? " is-checked" : ""}`}
          onClick={() => o.value !== value && onChange(o.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowDown") {
              e.preventDefault();
              move(i, 1);
            } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
              e.preventDefault();
              move(i, -1);
            }
          }}
        >
          {textOf(o)}
        </button>
      ))}
    </div>
  );
}
