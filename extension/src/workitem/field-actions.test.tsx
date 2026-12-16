import { test, expect, vi, afterEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { FieldActions, type FieldActionTemplate } from "./field-actions";
import type { SseChunk } from "@boardmate/shared";
import type { FieldRunChunk, FieldWriter } from "./apply";
import { t } from "../i18n/en";

function tmpl(over: Partial<FieldActionTemplate> & Pick<FieldActionTemplate, "refName" | "title">): FieldActionTemplate {
  return {
    id: over.refName,
    feature: "description",
    description: "",
    provenance: "standard",
    variables: { fixed: [], fields: [], unknown: [] },
    ...over,
  };
}

test("streams, shows the preview and only writes on apply", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Hello" };
    yield { type: "done" };
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={() => run()}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await screen.findByText("Hello");
  // Nothing is written to the field before the user applies.
  expect(writer.setFieldValue).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Use in field" }));
  await waitFor(() =>
    expect(writer.setFieldValue).toHaveBeenCalledWith("System.Description", "Hello"),
  );
});

test("the panel sits in one area with a minimum height (usable when the group sits low on the form)", () => {
  const { container } = render(<FieldActions templates={[tmpl({ refName: "System.Description", title: "Write description" })]} run={async function* () {}} writer={{ setFieldValue: vi.fn(async () => {}) }} />);
  expect(container.firstElementChild?.className).toBe("fp-panel");
  expect(container.querySelector(".fp-panel .dt-prompt-library")).not.toBeNull();
});

test("the focus view replaces the list; '← All templates' cancels the run and restores the list", async () => {
  let captured: AbortSignal | undefined;
  async function* run(_ref: string, signal: AbortSignal): AsyncIterable<SseChunk> {
    captured = signal;
    await new Promise(() => {});
    yield { type: "done" };
  }
  render(
    <FieldActions
      templates={[
        tmpl({ refName: "System.Description", title: "Write description" }),
        tmpl({ refName: "Microsoft.VSTS.Common.AcceptanceCriteria", title: "Write AC" }),
      ]}
      run={run}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  // The list is gone (hidden), the focus view shows the template and the target field.
  await screen.findByRole("heading", { name: "Write description" });
  expect(screen.queryByRole("button", { name: "Run Write AC" })).toBeNull();
  expect(screen.queryByRole("searchbox")).toBeNull();
  screen.getByText("to the Description field");
  // One AI notice in the view (P3): the disclaimer, no separate AI badge.
  expect(screen.queryByTestId("ai-badge")).toBeNull();
  expect(screen.getAllByText(t("ai.disclaimer"))).toHaveLength(1);
  const back = screen.getByRole("button", { name: /All templates/ });
  await waitFor(() => expect(document.activeElement).toBe(back));

  fireEvent.click(back);
  expect(captured!.aborted).toBe(true);
  await screen.findByRole("button", { name: "Run Write AC" });
  expect(screen.queryByRole("heading", { name: "Write description" })).toBeNull();
  // Focus back to the template's Run button.
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Run Write description" })));
});

test("the skeleton and the status row show before the first text, then the streaming text and Stop", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  async function* run(): AsyncIterable<SseChunk> {
    await gate;
    yield { type: "delta", text: "First words" };
    await new Promise(() => {});
  }
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={() => run()}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  const skeleton = await screen.findByTestId("preview-loading");
  expect(skeleton.getAttribute("aria-hidden")).toBe("true");
  screen.getByText("Reading the work item and writing a suggestion…");
  screen.getByRole("button", { name: /Stop/ });
  expect(screen.queryByRole("button", { name: "Use in field" })).toBeNull();
  release();
  await screen.findByText("First words");
  expect(screen.queryByTestId("preview-loading")).toBeNull();
  screen.getByText("Reading the work item and writing a suggestion…");
  screen.getByRole("button", { name: /Stop/ });
});

test("Stop aborts the stream; the response becomes incomplete with Run again and Use disabled if the text is empty", async () => {
  let captured: AbortSignal | undefined;
  async function* run(_ref: string, signal: AbortSignal): AsyncIterable<SseChunk> {
    captured = signal;
    await new Promise(() => {});
    yield { type: "done" };
  }
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={run}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  fireEvent.click(await screen.findByRole("button", { name: /Stop/ }));
  expect(captured!.aborted).toBe(true);
  await screen.findByText(t("preview.incomplete"));
  expect((screen.getByRole("button", { name: "Use in field" }) as HTMLButtonElement).disabled).toBe(true);
  screen.getByRole("button", { name: /Run again/ });
});

test("done response: the Suggestion (preselected) and Original tabs with the field's current value formatted", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "As a user I want to be able to sign in" };
    yield { type: "done" };
  }
  const readCurrent = vi.fn(async () => "<p>As a user I want to <b>sign</b> out</p>");
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={() => run()}
      readCurrent={readCurrent}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  const proposal = await screen.findByRole("tab", { name: "Suggestion" });
  expect(readCurrent).toHaveBeenCalledWith("System.Description");
  expect(proposal.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel").textContent).toBe("As a user I want to be able to sign in");
  fireEvent.click(screen.getByRole("tab", { name: "Original" }));
  const original = screen.getByRole("tabpanel");
  expect(original.querySelector("b")?.textContent).toBe("sign");
  expect(original.textContent).toBe("As a user I want to sign out");
  expect(document.querySelector(".run-diff, ins, del")).toBeNull();
  // The reminder to save only shows after Use in field (P2).
  expect(screen.queryByText(/save the work item/)).toBeNull();
  screen.getByText(t("ai.disclaimer"));
});

test("empty current value: only the suggestion, no tabs", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "New text" };
    yield { type: "done" };
  }
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={() => run()}
      readCurrent={async () => "<p></p>"}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await screen.findByRole("button", { name: "Use in field" });
  await screen.findByText("New text");
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByRole("tablist")).toBeNull();
});

test("Use in field writes to the template's target with the template's format (formatted → allowlisted HTML, without image)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: '<p>High <strong>risk</strong><img src=x onerror="alert(1)"></p>' };
    yield { type: "done" };
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[
        tmpl({ refName: "Custom.Risk", fieldLabel: "Risk", title: "Assess risk", format: "formatted", targetKind: "html" }),
      ]}
      run={() => run()}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Assess risk"));
  screen.getByText("to the Risk field");
  await screen.findByRole("button", { name: "Use in field" });
  // The preview is formatted and without the image.
  const view = document.querySelector(".run-view") as HTMLElement;
  expect(view.querySelector("strong")?.textContent).toBe("risk");
  expect(view.querySelector("img, [onerror]")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Use in field" }));
  await waitFor(() =>
    expect(writer.setFieldValue).toHaveBeenCalledWith("Custom.Risk", "<p>High <strong>risk</strong></p>"),
  );
});

test("a list is written as <ul> and shown as a bulleted list", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "- One\n- Two" };
    yield { type: "done" };
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "List", format: "list", targetKind: "html" })]}
      run={() => run()}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run List"));
  await screen.findByRole("button", { name: "Use in field" });
  expect(Array.from(document.querySelectorAll(".run-view li")).map((li) => li.textContent)).toEqual(["One", "Two"]);
  fireEvent.click(screen.getByRole("button", { name: "Use in field" }));
  await waitFor(() => expect(writer.setFieldValue).toHaveBeenCalledWith("System.Description", "<ul><li>One</li><li>Two</li></ul>"));
});

test("Run again restarts the same template (run is called again with the same field and template)", async () => {
  const calls: [string, string | undefined][] = [];
  async function* run(refName: string, _s: AbortSignal, templateId?: string): AsyncIterable<SseChunk> {
    calls.push([refName, templateId]);
    yield { type: "delta", text: `response ${calls.length}` };
    yield { type: "done" };
  }
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description", id: "p-1" })]}
      run={run}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await screen.findByText("response 1");
  fireEvent.click(await screen.findByRole("button", { name: /Run again/ }));
  await screen.findByText("response 2");
  expect(calls).toEqual([
    ["System.Description", "p-1"],
    ["System.Description", "p-1"],
  ]);
});

test("Cancel never writes to the field", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Hello" };
    yield { type: "done" };
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={() => run()}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await screen.findByText("Hello");
  fireEvent.click(await screen.findByRole("button", { name: t("preview.cancel") }));
  expect(writer.setFieldValue).not.toHaveBeenCalled();
});

test("new template after ← All templates: the previous stream is ignored – only the new field's content is written", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  function run(refName: string): AsyncIterable<SseChunk> {
    if (refName === "System.Description") {
      return (async function* () {
        yield { type: "delta", text: "A" };
        await gate;
        yield { type: "delta", text: "-OLD" };
        yield { type: "done" };
      })();
    }
    return (async function* () {
      yield { type: "delta", text: "B" };
      yield { type: "done" };
    })();
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[
        tmpl({ refName: "System.Description", title: "Description" }),
        tmpl({ refName: "Microsoft.VSTS.Common.AcceptanceCriteria", title: "AC" }),
      ]}
      run={run}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Description"));
  await screen.findByText("A");
  fireEvent.click(screen.getByRole("button", { name: /All templates/ }));
  fireEvent.click(await screen.findByLabelText("Run AC"));
  await screen.findByText("B");
  release(); // the first stream keeps emitting – should be ignored
  await new Promise((r) => setTimeout(r, 0));
  fireEvent.click(await screen.findByRole("button", { name: "Use in field" }));
  await waitFor(() =>
    expect(writer.setFieldValue).toHaveBeenCalledWith(
      "Microsoft.VSTS.Common.AcceptanceCriteria",
      "B",
    ),
  );
  expect(writer.setFieldValue).not.toHaveBeenCalledWith("System.Description", expect.anything());
});

test("an error chunk marks the response as incomplete", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "part" };
    yield { type: "error", message: "error" };
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={() => run()}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await screen.findByText(t("preview.incomplete"));
});

test("a thrown error in the stream marks the response as incomplete instead of getting stuck loading forever", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "part" };
    throw new Error("network error mid-stream");
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={() => run()}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  // Without the error handling this gets stuck on "Generating…" forever.
  await screen.findByText(t("preview.incomplete"));
  expect(screen.queryByTestId("preview-loading")).toBeNull();
});

test("selecting a specific template sends its id as templateId to run", async () => {
  const run = vi.fn((_templateId?: string) => {
    // empty — we only care about the call's arguments here
  });
  async function* fakeRun(_refName: string, _signal: AbortSignal, templateId?: string) {
    run(templateId);
    yield { type: "done" } as SseChunk;
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[
        tmpl({ refName: "System.Description", title: "Write description", id: "p-tmpl-9" }),
      ]}
      run={fakeRun}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await waitFor(() => expect(run).toHaveBeenCalledWith("p-tmpl-9"));
});

test("a running stream is aborted when the panel unmounts (work item switch) — no lingering AI cost", async () => {
  let captured: AbortSignal | undefined;
  async function* run(_ref: string, signal: AbortSignal): AsyncIterable<SseChunk> {
    captured = signal;
    await new Promise(() => {});
    yield { type: "done" };
  }
  const { unmount } = render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={run}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await waitFor(() => expect(captured).toBeDefined());
  unmount();
  expect(captured!.aborted).toBe(true);
});

// --- "Project context on" in the field panel ---

test("with project context a muted badge shows with the same tooltip as the chat — not clickable", () => {
  render(<FieldActions templates={[]} run={async function* () {}} writer={{} as FieldWriter} hasProjectContext />);
  const badge = screen.getByText(t("context.active"));
  expect(badge.getAttribute("title")).toBe(t("context.activeTitle"));
  expect(badge.closest("button, a")).toBeNull();
});

test("without project context no badge shows", () => {
  render(<FieldActions templates={[]} run={async function* () {}} writer={{} as FieldWriter} />);
  expect(screen.queryByText(t("context.active"))).toBeNull();
});

test("manageUrl reaches the More actions menu", async () => {
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={async function* () {}}
      writer={{} as FieldWriter}
      manageUrl="https://ado/p/_settings/x.settings-hub"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  expect(screen.getByRole("link", { name: /^Manage templates/ }).getAttribute("href")).toBe(
    "https://ado/p/_settings/x.settings-hub",
  );
});

test("empty field: the guidance shows as a notice — no diff, no Use button, writer is never called", async () => {
  async function* run(): AsyncIterable<FieldRunChunk> {
    yield { type: "notice", text: t("writing.empty") };
    yield { type: "done" };
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={run}
      readCurrent={async () => ""}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  const note = await screen.findByText(t("writing.empty"));
  expect(note.closest("[role='status']")).toBeTruthy();
  await screen.findByRole("button", { name: /Run again/ });
  screen.getByRole("button", { name: t("preview.cancel") });
  expect(screen.queryByRole("button", { name: "Use in field" })).toBeNull();
  expect(document.querySelector(".run-diff, .run-text, [role='tabpanel']")).toBeNull();
  expect(screen.queryByText(/save the work item to keep it/)).toBeNull();
  expect(writer.setFieldValue).not.toHaveBeenCalled();
});

test("formatted template: the stream shows without tags while the response comes in", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "<ul><li>a</li></ul>" };
    await gate;
    yield { type: "done" };
  }
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "List", format: "formatted", targetKind: "html" })]}
      run={() => run()}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run List"));
  await waitFor(() => expect(document.querySelector(".run-stream")?.textContent).toBe("a"));
  expect(document.querySelector(".run-view")?.textContent).not.toContain("<ul>");
  release();
});

const ACC = "Custom.Acceptance";
const multiTemplate = () =>
  tmpl({
    id: "multi",
    refName: "System.Description",
    title: "Fill in both",
    targetKind: "text",
    targetFields: [
      { refName: "System.Description", targetKind: "text" },
      { refName: ACC, fieldLabel: "Acceptance", targetKind: "text" },
    ],
  });

function streamOf(text: string) {
  return async function* (): AsyncIterable<SseChunk> {
    yield { type: "delta", text };
    yield { type: "done" };
  };
}

test("several fields: one tab per field, nothing is written until Use all, which writes each section to its field", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(<FieldActions templates={[multiTemplate()]} run={streamOf("### Description\nB-text\n### Acceptance\nA-text")} writer={writer} />);
  fireEvent.click(screen.getByLabelText("Run Fill in both"));
  await screen.findByRole("tab", { name: "Acceptance" });
  screen.getByText("B-text");
  expect(writer.setFieldValue).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "Acceptance" }));
  await screen.findByText("A-text");
  fireEvent.click(screen.getByRole("button", { name: "Use all" }));
  await waitFor(() => expect(writer.setFieldValue).toHaveBeenCalledTimes(2));
  expect(writer.setFieldValue).toHaveBeenCalledWith("System.Description", "B-text");
  expect(writer.setFieldValue).toHaveBeenCalledWith(ACC, "A-text");
});

test("several fields: a missing section shows as No suggestion and is never written; a field can be applied on its own", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(<FieldActions templates={[multiTemplate()]} run={streamOf("### Description\nB-text\n### Unknown\nX")} writer={writer} />);
  fireEvent.click(screen.getByLabelText("Run Fill in both"));
  fireEvent.click(await screen.findByRole("tab", { name: "Acceptance" }));
  await screen.findByText("No suggestion for Acceptance");
  expect((screen.getByRole("button", { name: "Use in Acceptance" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("tab", { name: "Description" }));
  fireEvent.click(await screen.findByRole("button", { name: "Use in Description" }));
  await waitFor(() => expect(writer.setFieldValue).toHaveBeenCalledWith("System.Description", "B-text"));
  expect(writer.setFieldValue).toHaveBeenCalledTimes(1);
  // The view stays; the applied field can't be written again.
  await screen.findByText("Written to Description");
  fireEvent.click(screen.getByRole("button", { name: "Use all" }));
  // Use all: the reminder to save for the fields, then Done goes back to the templates.
  await screen.findByText("Description, Acceptance is updated in the form — save the work item to keep it.");
  expect(writer.setFieldValue).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("tab", { name: "Acceptance" })).toBeNull());
});

// --- Step C: "Based on" (wiki pages) ---

test("Based on: the template's wiki pages show as links; unread pages give a notice", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "sources", sources: [{ key: "s1", kind: "wiki", title: "DoD", url: "https://ado/wiki/DoD" }], unreadWikiPages: 2 };
    yield { type: "delta", text: "Hello" };
    yield { type: "done" };
  }
  render(<FieldActions templates={[tmpl({ refName: "System.Description", title: "With wiki" })]} run={() => run()} writer={{ setFieldValue: vi.fn() }} orgUrl="https://ado" />);
  fireEvent.click(screen.getByLabelText("Run With wiki"));
  const link = await screen.findByRole("link", { name: "DoD" });
  expect(link.getAttribute("href")).toBe("https://ado/wiki/DoD");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
  screen.getByText("Based on:");
  screen.getByText("Couldn't read 2 wiki pages.");
});

test("without a sources chunk (a template without wiki) no Based on row", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Hello" };
    yield { type: "done" };
  }
  render(<FieldActions templates={[tmpl({ refName: "System.Description", title: "Without wiki" })]} run={() => run()} writer={{ setFieldValue: vi.fn() }} />);
  fireEvent.click(screen.getByLabelText("Run Without wiki"));
  await screen.findByText("Hello");
  expect(screen.queryByText("Based on:")).toBeNull();
});

test("startRequest runs the template (Write suggestion from Insights); the same key doesn't run again", async () => {
  const run = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Suggested text" };
    yield { type: "done" };
  });
  const t1 = tmpl({ id: "default-acceptance", refName: "Microsoft.VSTS.Common.AcceptanceCriteria", title: "Write AC" });
  const { rerender } = render(<FieldActions templates={[t1]} run={run} writer={{ setFieldValue: vi.fn(async () => {}) }} startRequest={{ templateId: t1.id, key: 1 }} />);
  await screen.findByText("Suggested text");
  expect(run).toHaveBeenCalledTimes(1);
  rerender(<FieldActions templates={[t1]} run={run} writer={{ setFieldValue: vi.fn(async () => {}) }} startRequest={{ templateId: t1.id, key: 1 }} />);
  expect(run).toHaveBeenCalledTimes(1);
});

test("the insights prop reaches the More actions menu", () => {
  const onOpen = vi.fn();
  render(<FieldActions templates={[]} run={vi.fn()} writer={{ setFieldValue: vi.fn(async () => {}) }} insights={{ detail: "Analyze work item", count: null, onOpen }} />);
  fireEvent.click(screen.getByRole("button", { name: /^More actions/ }));
  fireEvent.click(screen.getByRole("button", { name: /Insights/ }));
  expect(onOpen).toHaveBeenCalled();
});

test("the field panel has no Review button (the review is in Insights)", () => {
  render(<FieldActions templates={[tmpl({ refName: "System.Description", title: "Write" })]} run={vi.fn()} writer={{ setFieldValue: vi.fn(async () => {}) }} />);
  expect(screen.queryByRole("button", { name: /Review/ })).toBeNull();
});

test("Based on: only addresses the chat's source chips accept become links; the rest shows as text", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield {
      type: "sources",
      sources: [
        { key: "s1", kind: "wiki", title: "Evil", url: "javascript:alert(1)" },
        { key: "s2", kind: "wiki", title: "Foreign", url: "https://evil.example/wiki" },
        { key: "s3", kind: "wiki", title: "Ours", url: "https://ado/Proj/_wiki/wikis/W?pagePath=%2FDoD" },
        { key: "bad key!", kind: "wiki", title: "Broken", url: "https://ado/x" },
      ],
    };
    yield { type: "delta", text: "Hello" };
    yield { type: "done" };
  }
  render(<FieldActions templates={[tmpl({ refName: "System.Description", title: "With wiki" })]} run={() => run()} writer={{ setFieldValue: vi.fn() }} orgUrl="https://ado" />);
  fireEvent.click(screen.getByLabelText("Run With wiki"));
  await screen.findByRole("link", { name: "Ours" });
  expect(screen.getAllByRole("link")).toHaveLength(1);
  const row = document.querySelector(".built-on")!.textContent;
  expect(row).toContain("Evil");
  expect(row).toContain("Foreign");
  expect(row).not.toContain("Broken");
});

test("Based on without a known ADO address: wiki pages show as text, never a link", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "sources", sources: [{ key: "s1", kind: "wiki", title: "DoD", url: "https://ado/wiki/DoD" }] };
    yield { type: "delta", text: "Hello" };
    yield { type: "done" };
  }
  render(<FieldActions templates={[tmpl({ refName: "System.Description", title: "With wiki" })]} run={() => run()} writer={{ setFieldValue: vi.fn() }} />);
  fireEvent.click(screen.getByLabelText("Run With wiki"));
  await screen.findByText("DoD");
  expect(screen.queryByRole("link", { name: "DoD" })).toBeNull();
});

// --- Writes the form refuses ---

test("a refused field shows the error in the view, which stays", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Hello" };
    yield { type: "done" };
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => { throw new Error("The field is read-only."); }) };
  render(<FieldActions templates={[tmpl({ id: "m1", refName: "System.Description", title: "Write" })]} run={() => run()} writer={writer} />);
  fireEvent.click(screen.getByLabelText("Run Write"));
  fireEvent.click(await screen.findByRole("button", { name: "Use in field" }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The field is read-only.");
  // The view stays so the user can try again or copy the text.
  screen.getByRole("button", { name: "Use in field" });
});

test("several fields: a refused field isn't marked as written and the error shows", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => { throw new Error("Write refused."); }) };
  render(<FieldActions templates={[multiTemplate()]} run={streamOf("### Description\nB-text\n### Acceptance\nA-text")} writer={writer} />);
  fireEvent.click(screen.getByLabelText("Run Fill in both"));
  fireEvent.click(await screen.findByRole("button", { name: "Use in Description" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Write refused.");
  expect(screen.queryByText("Written to Description")).toBeNull();
});

test("several fields: a refused Use all doesn't leave the view", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => { throw new Error("Write refused."); }) };
  render(<FieldActions templates={[multiTemplate()]} run={streamOf("### Description\nB-text\n### Acceptance\nA-text")} writer={writer} />);
  fireEvent.click(screen.getByLabelText("Run Fill in both"));
  fireEvent.click(await screen.findByRole("button", { name: "Use all" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Write refused.");
  screen.getByRole("tab", { name: "Acceptance" });
});

// --- Standard templates that only show text ---

// The copy tests replace navigator.clipboard and document.execCommand: put the originals back after each test
// (own properties, which restoreMocks doesn't cover), so no later test sees the fakes.
const ownDescriptors = [
  [navigator, "clipboard", Object.getOwnPropertyDescriptor(navigator, "clipboard")],
  [document, "execCommand", Object.getOwnPropertyDescriptor(document, "execCommand")],
] as const;
afterEach(() => {
  for (const [target, key, descriptor] of ownDescriptors) {
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else delete (target as unknown as Record<string, unknown>)[key];
  }
});

const textOnly = () =>
  tmpl({ id: "default-bug-impact", refName: "", title: "Impact", feature: "summary", textOnly: true, targetKind: "text", format: "text" });

test("text only: the list shows 'Text only', the response shows with Copy and nothing is written or read", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Impact: <b>all</b>\nSuggested severity: High" };
    yield { type: "done" };
  }
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  const readCurrent = vi.fn(async () => "x");
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  render(<FieldActions templates={[textOnly()]} run={() => run()} writer={writer} readCurrent={readCurrent} />);
  screen.getByText("Text only");
  fireEvent.click(screen.getByLabelText("Run Impact"));
  const copyButton = await screen.findByRole("button", { name: "Copy" });
  screen.getByText(/Suggested severity: High/);
  screen.getByText("Shown as text — not written to the work item");
  expect(screen.queryByRole("button", { name: "Use in field" })).toBeNull();
  expect(screen.queryByText(/save the work item/)).toBeNull();
  fireEvent.click(copyButton);
  await screen.findByRole("button", { name: "Copied" });
  expect(screen.getAllByRole("status").some((e) => e.textContent === "Copied")).toBe(true);
  // The text is copied verbatim, as shown (no HTML parsing).
  expect(writeText).toHaveBeenCalledWith("Impact: <b>all</b>\nSuggested severity: High");
  expect(writer.setFieldValue).not.toHaveBeenCalled();
  expect(readCurrent).not.toHaveBeenCalled();
  // The view stays after the copy and can copy again.
  fireEvent.click(screen.getByRole("button", { name: "Copied" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
});

test("text only: a failed copy shows how to copy yourself", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Response" };
    yield { type: "done" };
  }
  Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) }, configurable: true });
  const exec = vi.fn(() => false);
  Object.defineProperty(document, "execCommand", { value: exec, configurable: true });
  render(<FieldActions templates={[textOnly()]} run={() => run()} writer={{ setFieldValue: vi.fn() }} />);
  fireEvent.click(screen.getByLabelText("Run Impact"));
  fireEvent.click(await screen.findByRole("button", { name: "Copy" }));
  expect((await screen.findByRole("alert")).textContent).toContain("select the text");
});

test("an error chunk shows its message (for example that the AI service isn't responding)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "error", message: "backend responded 503" };
  }
  render(<FieldActions templates={[tmpl({ refName: "System.Description", title: "Write" })]} run={() => run()} writer={{ setFieldValue: vi.fn() }} />);
  fireEvent.click(screen.getByLabelText("Run Write"));
  expect((await screen.findByRole("alert")).textContent).toContain("backend responded 503");
});

const IMG_A = '<img src="https://ado/_apis/wit/attachments/1?fileName=a.png" style="x">';
const IMG_B = '<img src="https://ado/_apis/wit/attachments/2?fileName=b.png">';

test("images: the suggestion shows the chip where the image ends up, warns about lost ones and writes the original image", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "New text\n[image 2]\nend" };
    yield { type: "done" };
  }
  const readCurrent = vi.fn(async () => `<p>old</p>${IMG_A}<p>more</p>${IMG_B}`);
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description", targetKind: "html" })]}
      run={() => run()}
      readCurrent={readCurrent}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await screen.findByText("1 image will be lost if you use the suggestion.");
  expect(screen.getByRole("tabpanel").querySelector(".img-chip")?.textContent).toBe("Image 2");
  expect(screen.getByRole("tabpanel").textContent).not.toContain("[image");
  // Original shows chips where the field's images are.
  fireEvent.click(screen.getByRole("tab", { name: "Original" }));
  expect([...screen.getByRole("tabpanel").querySelectorAll(".img-chip")].map((c) => c.textContent)).toEqual(["Image 1", "Image 2"]);
  fireEvent.click(screen.getByRole("button", { name: "Use in field" }));
  // The value is read again at write time; the image comes from there, never from the model's text.
  await waitFor(() =>
    expect(writer.setFieldValue).toHaveBeenCalledWith("System.Description", `New text<br>${IMG_B}<br>end`),
  );
  expect(readCurrent).toHaveBeenCalledTimes(2);
});

test("images: all markers kept → no warning", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "[image 1]\nText" };
    yield { type: "done" };
  }
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description", targetKind: "html" })]}
      run={() => run()}
      readCurrent={async () => `<p>x</p>${IMG_A}`}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await screen.findByRole("tab", { name: "Original" });
  expect(screen.queryByText(/will be lost if you use the suggestion/)).toBeNull();
});

// --- P2: the reminder to save only after Use in field, Undo, and long results in the result dialog ---

const streamText = (text: string) =>
  async function* (): AsyncIterable<SseChunk> {
    yield { type: "delta", text };
    yield { type: "done" };
  };

test("Use in field: only then the reminder to save shows, with Undo and Done; Done goes back to the list", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={streamText("Hello")}
      readCurrent={async () => "<p>Old</p>"}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  fireEvent.click(await screen.findByRole("button", { name: "Use in field" }));
  const hint = await screen.findByText("Description is updated in the form — save the work item to keep it.");
  expect(hint.closest("[role=status]")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Use in field" })).toBeNull();
  screen.getByRole("button", { name: "Undo" });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await screen.findByRole("button", { name: "Run Write description" });
  expect(writer.setFieldValue).toHaveBeenCalledTimes(1);
});

test("Undo writes the field's value from before Use in field back, and the suggestion can be used again", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={streamText("Hello")}
      readCurrent={async () => "<p>Old</p>"}
      writer={writer}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  fireEvent.click(await screen.findByRole("button", { name: "Use in field" }));
  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
  await screen.findByRole("button", { name: "Use in field" });
  expect(writer.setFieldValue).toHaveBeenLastCalledWith("System.Description", "<p>Old</p>");
  expect(screen.queryByText(/save the work item/)).toBeNull();
});

test("a double click on Use in field writes once, and Undo still restores the value from before", async () => {
  // The form's field: what Use in field writes is what the next read returns.
  let value = "<p>Old</p>";
  let release: () => void = () => {};
  const setFieldValue = vi.fn(async (_ref: string, v: unknown) => {
    await new Promise<void>((r) => (release = r));
    value = String(v);
  });
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={streamText("Hello")}
      readCurrent={async () => value}
      writer={{ setFieldValue }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  const use = await screen.findByRole("button", { name: "Use in field" });
  fireEvent.click(use);
  await waitFor(() => expect(setFieldValue).toHaveBeenCalledTimes(1));
  // While the write is in flight: Use and Run again are disabled, and a second click writes nothing.
  expect((use as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: /Run again/ }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(use);
  release();
  const undo = await screen.findByRole("button", { name: "Undo" });
  expect(setFieldValue).toHaveBeenCalledTimes(1);
  fireEvent.click(undo);
  fireEvent.click(undo); // a double click on Undo writes once too
  await waitFor(() => expect(setFieldValue).toHaveBeenCalledTimes(2));
  release();
  await screen.findByRole("button", { name: "Use in field" });
  expect(setFieldValue).toHaveBeenCalledTimes(2);
  expect(setFieldValue).toHaveBeenLastCalledWith("System.Description", "<p>Old</p>");
});

test("a refused Undo says so and keeps Undo and Done", async () => {
  const setFieldValue = vi.fn(async () => {});
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={streamText("Hello")}
      readCurrent={async () => "<p>Old</p>"}
      writer={{ setFieldValue }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  fireEvent.click(await screen.findByRole("button", { name: "Use in field" }));
  const undo = await screen.findByRole("button", { name: "Undo" });
  setFieldValue.mockRejectedValueOnce(new Error("read-only"));
  fireEvent.click(undo);
  await screen.findByText("Couldn't undo — change the field in the form yourself.");
  screen.getByRole("button", { name: "Done" });
});

const LONG = Array.from({ length: 8 }, (_, i) => `- Given order ${i + 1}, when points are calculated, then they are added`).join("\n");

function renderLong(over: { openResultDialog?: ReturnType<typeof vi.fn>; writer?: FieldWriter; run?: () => AsyncIterable<SseChunk> } = {}) {
  const openResultDialog = over.openResultDialog ?? vi.fn();
  const writer = over.writer ?? { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "Microsoft.VSTS.Common.AcceptanceCriteria", title: "Write AC", format: "list", targetKind: "html" })]}
      run={over.run ?? streamText(LONG)}
      readCurrent={async () => "<p>Old criteria</p>"}
      writer={writer}
      openResultDialog={openResultDialog}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write AC"));
  return { openResultDialog, writer };
}

type DialogArgs = [import("./result-dialog-config").ResultDialogData, (result: unknown) => void];

test("a long result opens the result dialog once it's done: the template, the field, the current value and the value that's written", async () => {
  const { openResultDialog } = renderLong();
  await waitFor(() => expect(openResultDialog).toHaveBeenCalledTimes(1));
  const [data] = openResultDialog.mock.calls[0] as DialogArgs;
  expect(data).toMatchObject({ title: "Write AC", fieldName: "Acceptance criteria", current: "<p>Old criteria</p>", formatted: true });
  expect(data.proposal.startsWith("<ul><li>Given order 1")).toBe(true);
  // The panel's own view stays behind the dialog (it's modal).
  screen.getByRole("heading", { name: "Write AC" });
});

test("result dialog: Use in field writes in the panel, Undo writes the old value back, Done goes back to the list", async () => {
  const { openResultDialog, writer } = renderLong();
  await waitFor(() => expect(openResultDialog).toHaveBeenCalled());
  const [data, onClose] = openResultDialog.mock.calls[0] as DialogArgs;
  expect(await data.use()).toBeNull();
  expect(writer.setFieldValue).toHaveBeenCalledWith("Microsoft.VSTS.Common.AcceptanceCriteria", data.proposal);
  expect(await data.undo()).toBeNull();
  expect(writer.setFieldValue).toHaveBeenLastCalledWith("Microsoft.VSTS.Common.AcceptanceCriteria", "<p>Old criteria</p>");
  expect(await data.use()).toBeNull();
  onClose("done");
  await screen.findByRole("button", { name: "Run Write AC" });
});

test("result dialog: a refused write returns the error to the dialog", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => Promise.reject(new Error("The field is read-only"))) };
  const { openResultDialog } = renderLong({ writer });
  await waitFor(() => expect(openResultDialog).toHaveBeenCalled());
  const [data] = openResultDialog.mock.calls[0] as DialogArgs;
  expect(await data.use()).toBe("The field is read-only");
});

test("result dialog: Run again runs the template again (and opens the dialog again); Cancel or × before Use goes back to the list", async () => {
  const run = vi.fn(streamText(LONG));
  const { openResultDialog, writer } = renderLong({ run });
  await waitFor(() => expect(openResultDialog).toHaveBeenCalledTimes(1));
  (openResultDialog.mock.calls[0] as DialogArgs)[1]("rerun");
  await waitFor(() => expect(openResultDialog).toHaveBeenCalledTimes(2));
  expect(run).toHaveBeenCalledTimes(2);
  (openResultDialog.mock.calls[1] as DialogArgs)[1](undefined);
  await screen.findByRole("button", { name: "Run Write AC" });
  expect(writer.setFieldValue).not.toHaveBeenCalled();
});

test("result dialog: closed with × after Use in field keeps the value, goes back to the list", async () => {
  const { openResultDialog, writer } = renderLong();
  await waitFor(() => expect(openResultDialog).toHaveBeenCalled());
  const [data, onClose] = openResultDialog.mock.calls[0] as DialogArgs;
  await data.use();
  onClose(undefined);
  await screen.findByRole("button", { name: "Run Write AC" });
  expect(writer.setFieldValue).toHaveBeenCalledTimes(1);
});

test("short results, text-only templates and several fields stay in the panel (no dialog)", async () => {
  const openResultDialog = vi.fn();
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Title", title: "Improve the title", targetKind: "line" })]}
      run={streamText("A clear title")}
      readCurrent={async () => "Old title"}
      writer={writer}
      openResultDialog={openResultDialog}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Improve the title"));
  await screen.findByRole("button", { name: "Use in field" });
  await new Promise((r) => setTimeout(r, 0));
  expect(openResultDialog).not.toHaveBeenCalled();
});

test("test steps: the Steps row sits at the top of the list; a dirty form gets the save note and nothing opens", async () => {
  const onOpen = vi.fn(async () => "dirty" as const);
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={async function* () {}}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
      testSteps={{ mode: "improve", onOpen }}
    />,
  );
  const rows = Array.from(document.querySelectorAll(".fp-row .fp-title, .fp-card .fp-title")).map((e) => e.textContent);
  expect(rows[0]).toBe("Improve test steps");
  expect(screen.getByText("Steps")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Run Improve test steps"));
  expect((await screen.findByRole("status")).textContent).toBe("Save the work item first, then write test steps.");
  expect(onOpen).toHaveBeenCalledTimes(1);
});

test("test steps: no Steps field, no row", () => {
  render(<FieldActions templates={[tmpl({ refName: "System.Description", title: "Write description" })]} run={async function* () {}} writer={{ setFieldValue: vi.fn(async () => {}) }} />);
  expect(screen.queryByText("Write test steps")).toBeNull();
});

test("a run gate stands in front of the run, gives the run it starts with, and its cancel returns to the list", async () => {
  const panelRun = vi.fn(async function* (): AsyncIterable<SseChunk> {});
  async function* gatedRun(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "From the gate" };
    yield { type: "done" };
  }
  let cancel: (() => void) | undefined;
  let open: (() => void) | undefined;
  function Gate({ onCancel, children }: { onCancel: () => void; children: (run: typeof gatedRun) => preact.ComponentChildren }) {
    const [ready, setReady] = useState(false);
    cancel = onCancel;
    open = () => setReady(true);
    return ready ? <>{children(gatedRun)}</> : <p>Set up your AI connection</p>;
  }
  render(
    <FieldActions
      templates={[tmpl({ refName: "System.Description", title: "Write description" })]}
      run={panelRun}
      runGate={Gate}
      writer={{ setFieldValue: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await screen.findByText("Set up your AI connection");
  act(() => open!());
  await screen.findByText("From the gate");
  expect(panelRun).not.toHaveBeenCalled();
  act(() => cancel!());
  await screen.findByLabelText("Run Write description");
});

test("a re-render during a gated run keeps the run: the model is called once", async () => {
  const gatedRun = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Still here" };
    await new Promise(() => {});
  });
  // A stable gate, as the panel builds it once (index.tsx).
  function Gate({ children }: { onCancel: () => void; children: (run: typeof gatedRun) => preact.ComponentChildren }) {
    return <>{children(gatedRun)}</>;
  }
  const props = {
    templates: [tmpl({ refName: "System.Description", title: "Write description" })],
    run: async function* (): AsyncIterable<SseChunk> {},
    runGate: Gate,
    writer: { setFieldValue: vi.fn(async () => {}) },
  };
  const { rerender } = render(<FieldActions {...props} />);
  fireEvent.click(screen.getByLabelText("Run Write description"));
  await screen.findByText("Still here");
  // The Insights rules arriving or a save: the panel renders again with new callbacks.
  rerender(<FieldActions {...props} run={async function* () {}} />);
  rerender(<FieldActions {...props} hasProjectContext />);
  await screen.findByText("Still here");
  expect(gatedRun).toHaveBeenCalledTimes(1);
});
