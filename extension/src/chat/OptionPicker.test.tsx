import { test, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { ChoiceButtons, OptionPicker, PICKER_MAX_ROWS } from "./OptionPicker";
import type { PickerOption } from "./path-options";

const OPTIONS: PickerOption[] = [
  { value: "Project\\Team\\Sprint 5", group: "Current sprint" },
  { value: "Project", group: "All" },
  { value: "Project\\Team\\Sprint 4", group: "All" },
  { value: "", label: "Project default" },
];

/** The picker with its own state, as in a card. */
function Harness(props: { options?: readonly PickerOption[]; allowFree?: boolean; onChange?: (v: string) => void; initial?: string; warning?: string }) {
  const [value, setValue] = useState(props.initial ?? "Project");
  return (
    <OptionPicker
      label="Iteration"
      value={value}
      options={props.options ?? OPTIONS}
      allowFree={props.allowFree}
      warning={props.warning}
      onChange={(v) => {
        setValue(v);
        props.onChange?.(v);
      }}
    />
  );
}

const box = () => screen.getByRole("combobox", { name: "Iteration" }) as HTMLInputElement;
const key = (k: string) => fireEvent.keyDown(box(), { key: k });

test("combobox roles: aria-expanded, aria-controls, aria-activedescendant", () => {
  render(<Harness />);
  expect(box().getAttribute("aria-expanded")).toBe("false");
  key("ArrowDown");
  expect(box().getAttribute("aria-expanded")).toBe("true");
  const list = screen.getByRole("listbox");
  expect(box().getAttribute("aria-controls")).toBe(list.id);
  const active = box().getAttribute("aria-activedescendant");
  expect(active && document.getElementById(active)?.getAttribute("role")).toBe("option");
});

test("filters on a substring of the whole path, case-insensitive", () => {
  render(<Harness />);
  fireEvent.input(box(), { target: { value: "sprint 5" } });
  const options = screen.getAllByRole("option").map((o) => o.textContent);
  expect(options).toEqual(["Project\\Team\\Sprint 5"]);
});

test("arrow down/up, Home/End and Enter select", () => {
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  key("ArrowDown"); // opens on the selected value (Project)
  key("ArrowDown");
  key("Enter");
  expect(onChange).toHaveBeenLastCalledWith("Project\\Team\\Sprint 4");
  key("ArrowDown");
  key("Home");
  key("Enter");
  expect(onChange).toHaveBeenLastCalledWith("Project\\Team\\Sprint 5");
  key("ArrowDown");
  key("End");
  key("ArrowUp");
  key("Enter");
  expect(onChange).toHaveBeenLastCalledWith("Project\\Team\\Sprint 4");
  key("ArrowDown");
  key("End");
  key("Enter");
  expect(onChange).toHaveBeenLastCalledWith("");
  expect(box().value).toBe("Project default");
});

test("Escape closes the list and keeps the value", () => {
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  fireEvent.input(box(), { target: { value: "sprint" } });
  key("Escape");
  expect(box().getAttribute("aria-expanded")).toBe("false");
  expect(box().value).toBe("Project");
  expect(onChange).not.toHaveBeenCalled();
});

test("5000 options: at most 50 rows and the row '4950 more — type to filter'", () => {
  const many = Array.from({ length: 5000 }, (_, i) => ({ value: `P\\Area ${i}` }));
  render(<Harness options={many} initial="" />);
  key("ArrowDown");
  expect(screen.getAllByRole("option")).toHaveLength(PICKER_MAX_ROWS);
  screen.getByText("4950 more — type to filter");
  fireEvent.input(box(), { target: { value: "Area 4999" } });
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["P\\Area 4999"]);
});

test("allowFree: Enter on custom text selects the text", () => {
  const onChange = vi.fn();
  render(<Harness allowFree onChange={onChange} />);
  fireEvent.input(box(), { target: { value: "Project\\New" } });
  key("Enter");
  expect(onChange).toHaveBeenLastCalledWith("Project\\New");
});

test("without allowFree the value is restored on blur", () => {
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  fireEvent.input(box(), { target: { value: "made-up" } });
  fireEvent.blur(box());
  expect(box().value).toBe("Project");
  expect(onChange).not.toHaveBeenCalled();
});

test("a click on an option selects it", () => {
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  key("ArrowDown");
  fireEvent.mouseDown(screen.getByRole("option", { name: "Project\\Team\\Sprint 5" }));
  expect(onChange).toHaveBeenLastCalledWith("Project\\Team\\Sprint 5");
  expect(box().getAttribute("aria-expanded")).toBe("false");
});

test("group headings are shown once per group", () => {
  render(<Harness />);
  key("ArrowDown");
  expect(screen.getAllByText("All")).toHaveLength(1);
  expect(screen.getAllByText("Current sprint")).toHaveLength(1);
});

test("each group heading names a role=group holding its options; the same value in two groups shows in both", () => {
  const options: PickerOption[] = [
    { value: "Project\\Team\\Sprint 5", group: "Current sprint" },
    { value: "Project\\Team\\Sprint 5", group: "All" },
    { value: "Project", group: "All" },
  ];
  render(<Harness options={options} />);
  key("ArrowDown");
  const current = screen.getByRole("group", { name: "Current sprint" });
  const all = screen.getByRole("group", { name: "All" });
  expect([...current.querySelectorAll("[role=option]")].map((o) => o.textContent)).toEqual(["Project\\Team\\Sprint 5"]);
  expect([...all.querySelectorAll("[role=option]")].map((o) => o.textContent)).toEqual(["Project\\Team\\Sprint 5", "Project"]);
  expect(screen.getAllByRole("option")).toHaveLength(3);
});

test("no matches shows No matches", () => {
  render(<Harness />);
  fireEvent.input(box(), { target: { value: "zzz" } });
  screen.getByText("No matches");
});

test("warning is shown under the field and is linked to it", () => {
  render(<Harness warning="Not in the project" />);
  const warning = screen.getByText("Not in the project");
  expect(box().getAttribute("aria-describedby")).toBe(warning.id);
});

test("ChoiceButtons: radio group, arrows move the selection, the selected option has aria-checked", () => {
  const onChange = vi.fn();
  function Choice() {
    const [value, setValue] = useState("Active");
    return (
      <ChoiceButtons
        label="Status"
        value={value}
        options={[{ value: "New" }, { value: "Active" }, { value: "Closed" }]}
        onChange={(v) => {
          setValue(v);
          onChange(v);
        }}
      />
    );
  }
  render(<Choice />);
  screen.getByRole("radiogroup", { name: "Status" });
  const active = screen.getByRole("radio", { name: "Active" });
  expect(active.getAttribute("aria-checked")).toBe("true");
  expect(active.tabIndex).toBe(0);
  expect(screen.getByRole("radio", { name: "New" }).tabIndex).toBe(-1);
  fireEvent.keyDown(active, { key: "ArrowRight" });
  expect(onChange).toHaveBeenLastCalledWith("Closed");
  fireEvent.keyDown(screen.getByRole("radio", { name: "Closed" }), { key: "ArrowRight" });
  expect(onChange).toHaveBeenLastCalledWith("New"); // wraps around
  fireEvent.click(screen.getByRole("radio", { name: "Active" }));
  expect(onChange).toHaveBeenLastCalledWith("Active");
});

// --- Final review ---

test("allowFree: blur after filtering doesn't enter the filter text", () => {
  const onChange = vi.fn();
  render(<Harness allowFree onChange={onChange} />);
  fireEvent.input(box(), { target: { value: "sprint 5" } });
  fireEvent.blur(box());
  expect(onChange).not.toHaveBeenCalled();
  expect(box().value).toBe("Project");
});

test("allowFree: blur with text that exactly matches an option (case-insensitive) selects it", () => {
  const onChange = vi.fn();
  render(<Harness allowFree onChange={onChange} />);
  fireEvent.input(box(), { target: { value: "project\\team\\sprint 4" } });
  fireEvent.blur(box());
  expect(onChange).toHaveBeenLastCalledWith("Project\\Team\\Sprint 4");
});

test("allowFree: Enter after filtering selects the top match, not the filter text", () => {
  const onChange = vi.fn();
  render(<Harness allowFree onChange={onChange} />);
  fireEvent.input(box(), { target: { value: "sprint" } });
  key("Enter");
  expect(onChange).toHaveBeenLastCalledWith("Project\\Team\\Sprint 5");
});

test("allowFree: an emptied field and Enter give an empty value", () => {
  const onChange = vi.fn();
  render(<Harness allowFree onChange={onChange} />);
  fireEvent.input(box(), { target: { value: "" } });
  key("Enter");
  expect(onChange).toHaveBeenLastCalledWith("");
});

test("the highlighted row is scrolled into view", () => {
  const scroll = vi.fn();
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scroll;
  render(<Harness />);
  key("ArrowDown");
  key("End");
  expect(scroll).toHaveBeenLastCalledWith({ block: "nearest" });
  Element.prototype.scrollIntoView = original;
});

test("value null: nothing selected, the placeholder shows and every choice is sent, even an empty value", () => {
  const onChange = vi.fn();
  render(<OptionPicker label="Iteration" value={null} placeholder="Select …" options={OPTIONS} onChange={onChange} />);
  expect(box().value).toBe("");
  expect(box().placeholder).toBe("Select …");
  key("ArrowDown");
  key("End");
  key("Enter");
  expect(onChange).toHaveBeenLastCalledWith("");
});

test("labelledBy: a visible label gives the field's and the list's name (instead of aria-label)", () => {
  render(
    <>
      <span id="lbl">Sprint</span>
      <OptionPicker label="Sprint" labelledBy="lbl" value={null} options={OPTIONS} onChange={() => {}} />
    </>,
  );
  const box = screen.getByRole("combobox", { name: "Sprint" });
  expect(box.getAttribute("aria-labelledby")).toBe("lbl");
  expect(box.hasAttribute("aria-label")).toBe(false);
  fireEvent.keyDown(box, { key: "ArrowDown" });
  expect(screen.getByRole("listbox", { name: "Sprint" }).getAttribute("aria-labelledby")).toBe("lbl");
});
