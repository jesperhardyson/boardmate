import { test, expect, vi } from "vitest";
import { templateVariables, type CompleteRequest, type SseChunk } from "@boardmate/shared";
import {
  featureForField,
  fieldForFeature,
  applyToField,
  fieldValueFor,
  formValueText,
  shouldPromptWritingMode,
  runFieldAction,
  templateValues,
  type FieldRunChunk,
  type FieldWriter,
} from "./apply";

test("featureForField maps supported fields", () => {
  expect(featureForField("System.Description")).toBe("description");
  expect(featureForField("Microsoft.VSTS.Common.AcceptanceCriteria")).toBe("acceptance");
  expect(featureForField("Microsoft.VSTS.TCM.ReproSteps")).toBe("repro");
});

test("fieldForFeature is the inverse of featureForField", () => {
  expect(fieldForFeature("description")).toBe("System.Description");
  expect(fieldForFeature("acceptance")).toBe("Microsoft.VSTS.Common.AcceptanceCriteria");
  expect(fieldForFeature("repro")).toBe("Microsoft.VSTS.TCM.ReproSteps");
});

test("fieldForFeature gives null for a feature without a field (for example writing mode)", () => {
  expect(fieldForFeature("writing-mode")).toBeNull();
});

test("featureForField gives null for a custom/unknown field", () => {
  expect(featureForField("Custom.Requirement")).toBeNull();
});

test("applyToField writes the value via the form service", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  await applyToField(writer, "System.Description", "new text");
  expect(writer.setFieldValue).toHaveBeenCalledWith("System.Description", "new text"); // plain text without special characters is unchanged
});

test("applyToField keeps line breaks and escapes text (the fields are HTML)", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  await applyToField(writer, "Microsoft.VSTS.Common.AcceptanceCriteria", "Given A\nWhen B\n\nThen <C> & D");
  expect(writer.setFieldValue).toHaveBeenCalledWith(
    "Microsoft.VSTS.Common.AcceptanceCriteria",
    "Given A<br>When B<br><br>Then &lt;C&gt; &amp; D",
  );
});

async function collect(it: AsyncIterable<FieldRunChunk>): Promise<FieldRunChunk[]> {
  const out: FieldRunChunk[] = [];
  for await (const c of it) out.push(c);
  return out;
}

test("runFieldAction sends the actual field value, not empty", async () => {
  let captured: CompleteRequest | undefined;
  async function* runComplete(req: CompleteRequest): AsyncIterable<SseChunk> {
    captured = req;
    yield { type: "done" };
  }
  await collect(
    runFieldAction({
      feature: "description",
      projectId: "p1",
      workItemId: 42,
      readField: async () => "existing text in the field",
      runComplete,
      signal: new AbortController().signal,
    }),
  );
  expect(captured?.fieldContent).toBe("existing text in the field");
});

test("runFieldAction sends templateId when a specific template is selected", async () => {
  let captured: CompleteRequest | undefined;
  async function* runComplete(req: CompleteRequest): AsyncIterable<SseChunk> {
    captured = req;
    yield { type: "done" };
  }
  await collect(
    runFieldAction({
      feature: "description",
      projectId: "p1",
      workItemId: 42,
      template: { id: "proj-tmpl-1", target: "System.Description", variables: templateVariables(""), readText: async () => "" },
      readField: async () => "text",
      runComplete,
      signal: new AbortController().signal,
    }),
  );
  expect(captured?.templateId).toBe("proj-tmpl-1");
});

test("runFieldAction: a review without a target field sends no target (the engine would refuse it)", async () => {
  let captured: CompleteRequest | undefined;
  async function* runComplete(req: CompleteRequest): AsyncIterable<SseChunk> {
    captured = req;
    yield { type: "done" };
  }
  await collect(
    runFieldAction({
      feature: "review",
      projectId: "p1",
      workItemId: 42,
      template: { id: "default-review-ready", target: "", variables: templateVariables(""), readText: async () => "", runnable: ["a"] },
      readField: async () => "",
      runComplete,
      signal: new AbortController().signal,
    }),
  );
  expect(captured?.templateId).toBe("default-review-ready");
  expect(captured && "target" in captured).toBe(false);
  expect(captured?.runnable).toEqual(["a"]);
});

test("runFieldAction: an empty field gives guidance without an AI call", async () => {
  const runComplete = vi.fn();
  const chunks = await collect(
    runFieldAction({
      feature: "description",
      projectId: "p1",
      workItemId: 42,
      readField: async () => "",
      runComplete,
      signal: new AbortController().signal,
    }),
  );
  expect(runComplete).not.toHaveBeenCalled();
  // The guidance is a separate message, never a delta that can be written to the field.
  expect(chunks.some((c) => c.type === "notice" && c.text?.includes("writing mode"))).toBe(true);
  expect(chunks.some((c) => c.type === "delta")).toBe(false);
  expect(chunks.some((c) => c.type === "done")).toBe(true);
});

test("empty field → suggest writing mode", () => {
  expect(shouldPromptWritingMode("", "description")).toBe(true);
  expect(shouldPromptWritingMode("  ", "description")).toBe(true);
  expect(shouldPromptWritingMode("has text", "description")).toBe(false);
  expect(shouldPromptWritingMode("", "writing-mode")).toBe(false);
});

// --- target via field, variable values and format ---

const NO_VARS = templateVariables("");

async function capture(args: Partial<Parameters<typeof runFieldAction>[0]>): Promise<{
  req: CompleteRequest | undefined;
  chunks: FieldRunChunk[];
}> {
  let req: CompleteRequest | undefined;
  async function* runComplete(r: CompleteRequest): AsyncIterable<SseChunk> {
    req = r;
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  const chunks = await collect(
    runFieldAction({
      feature: "description",
      projectId: "p1",
      workItemId: 42,
      readField: async () => "",
      runComplete,
      signal: new AbortController().signal,
      ...args,
    }),
  );
  return { req, chunks };
}

test("a template on an empty target field runs and shows no notice", async () => {
  const { req, chunks } = await capture({
    readField: async () => "",
    template: { id: "t1", target: "Custom.Risk", variables: NO_VARS, readText: async () => "" },
  });
  expect(req).toBeDefined();
  expect(chunks.some((c) => c.type === "notice")).toBe(false);
  expect(chunks.some((c) => c.type === "delta")).toBe(true);
  expect(req?.target).toBe("Custom.Risk");
  expect(req?.templateId).toBe("t1");
});

test("writing mode (no template) keeps the notice for an empty field", async () => {
  const { req, chunks } = await capture({ readField: async () => "  " });
  expect(req).toBeUndefined();
  expect(chunks.some((c) => c.type === "notice")).toBe(true);
});

test("values contains only the template's used variables, as text; unknown and related ones aren't sent", async () => {
  const read = vi.fn(async (ref: string) =>
    ({ "System.Title": "Sign in", "Custom.Risk": "High", "System.State": "New" })[ref] ?? "",
  );
  const { req } = await capture({
    readField: async () => "<p>old</p>",
    template: {
      id: "t1",
      target: "System.Description",
      variables: templateVariables("{{title}} {{field:Custom.Risk}} {{parent}} {{project_context}} {{unknown}}"),
      readText: read,
    },
  });
  expect(req?.values).toEqual({ title: "Sign in", "field:Custom.Risk": "High" });
  expect(read.mock.calls.map(([r]) => r).sort()).toEqual(["Custom.Risk", "System.Title"]);
});

test("a template without variables sends the standard input: title, type, state, description and the target field", async () => {
  const read = vi.fn(async (ref: string) =>
    ({
      "System.Title": "T",
      "System.WorkItemType": "Bug",
      "System.State": "New",
      "System.Description": "B",
      "Custom.Risk": "R",
      "System.Tags": "x",
    })[ref] ?? "",
  );
  const { req } = await capture({
    template: { id: "t1", target: "Custom.Risk", variables: NO_VARS, readText: read },
  });
  expect(req?.values).toEqual({ title: "T", type: "Bug", status: "New", description: "B", field: "R" });
});

test("an unreadable field gives an empty string; a value is capped at the limit", async () => {
  const { req } = await capture({
    template: {
      id: "t1",
      target: "System.Description",
      variables: templateVariables("{{title}} {{field:Custom.Missing}}"),
      readText: async (ref) => {
        if (ref === "Custom.Missing") throw new Error("unknown field");
        return "x".repeat(5000);
      },
    },
  });
  expect(req?.values).toEqual({ title: "x".repeat(4000), "field:Custom.Missing": "" });
});

test("a formatted response with <img onerror> is written without the image (allowlist)", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  await applyToField(writer, "Custom.Risk", '<p>Risk<img src=x onerror="alert(1)"></p>', "formatted", "html");
  expect(writer.setFieldValue).toHaveBeenCalledWith("Custom.Risk", "<p>Risk</p>");
});

test("a list is written as <ul>", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  await applyToField(writer, "System.Description", "- One\n- Two & three", "list", "html");
  expect(writer.setFieldValue).toHaveBeenCalledWith("System.Description", "<ul><li>One</li><li>Two &amp; three</li></ul>");
});

test("a multi-line text field (PlainText) is forced to plain text regardless of format and keeps line breaks", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  await applyToField(writer, "Custom.Note", "  <b>Row 1</b> & x\nRow 2\n", "formatted", "text");
  expect(writer.setFieldValue).toHaveBeenCalledWith("Custom.Note", "<b>Row 1</b> & x\nRow 2");
});

test("a single-line string field (String, for example Title): whitespace and line breaks become one space", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  await applyToField(writer, "System.Title", "  <b>New</b> &\n\n better\t title\r\n", "formatted", "line");
  expect(writer.setFieldValue).toHaveBeenCalledWith("System.Title", "<b>New</b> & better title");
});

test("a single-line string field is cut to 255 characters (ADO refuses longer titles)", () => {
  expect(fieldValueFor("a".repeat(300), "text", "line")).toHaveLength(255);
});

test("formValueText: an identity object gives displayName, otherwise uniqueName, otherwise an empty string — never [object Object]", () => {
  expect(formValueText({ displayName: "Anna A", uniqueName: "anna@x" })).toBe("Anna A");
  expect(formValueText({ uniqueName: "anna@x" })).toBe("anna@x");
  expect(formValueText({ id: 1 })).toBe("");
  expect(formValueText(null)).toBe("");
  expect(formValueText(undefined)).toBe("");
  expect(formValueText("Anna <anna@x>")).toBe("Anna <anna@x>");
  expect(formValueText(3)).toBe("3");
});

test("unknown field type: the format is forced to text and the text is escaped (never raw HTML)", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  await applyToField(writer, "Custom.X", "<img src=x onerror=a>\nline", "formatted");
  expect(writer.setFieldValue).toHaveBeenCalledWith("Custom.X", "&lt;img src=x onerror=a&gt;<br>line");
});

test("several targets: targets with display names, type and runnable templates are sent; the field is read from the first target", async () => {
  const read = vi.fn(async (ref: string) => ({ "System.Description": "B" })[ref] ?? "");
  const { req } = await capture({
    type: "Requirement",
    template: {
      id: "m",
      target: "System.Description",
      targets: [{ ref: "System.Description", name: "Description text" }, { ref: "Custom.Acc", name: "Acceptance" }],
      runnable: ["default-acceptance"],
      variables: templateVariables("{{field}}"),
      readText: read,
    },
  });
  expect(req?.targets).toEqual([{ ref: "System.Description", name: "Description text" }, { ref: "Custom.Acc", name: "Acceptance" }]);
  expect(req?.type).toBe("Requirement");
  expect(req?.runnable).toEqual(["default-acceptance"]);
  expect(req?.values).toEqual({ field: "B" });
});

test("templateValues: a template with only {{wiki}} sends the standard input (the engine reads wiki)", async () => {
  const values = await templateValues({
    id: "w",
    target: "System.Description",
    variables: templateVariables("Follow the DoD in {{wiki}}."),
    readText: async (ref) => (ref === "System.Title" ? "Export" : ""),
  });
  expect(values.title).toBe("Export");
  expect(values).not.toHaveProperty("wiki");
});

test("templateValues: only values from the target field are read with image markers", async () => {
  const read = vi.fn(async (_ref: string, _images: boolean) => "x");
  await templateValues({
    id: "t1",
    target: "System.Description",
    variables: templateVariables("{{field}} {{description}} {{acceptance_criteria}} {{field:Custom.Risk}}"),
    readText: read,
  });
  const calls = Object.fromEntries(read.mock.calls.map(([ref, images]) => [ref, images]));
  expect(calls).toEqual({
    "System.Description": true,
    "Microsoft.VSTS.Common.AcceptanceCriteria": false,
    "Custom.Risk": false,
  });
});

test("fieldValueFor: string fields and text fields remove image markers", () => {
  expect(fieldValueFor("Title [image 1] here", "text", "line")).toBe("Title here");
  expect(fieldValueFor("Row\n[image 1]", "text", "text")).toBe("Row");
  // HTML fields keep the marker until the write.
  expect(fieldValueFor("Row\n[image 1]", "text", "html")).toBe("Row<br>[image 1]");
});

test("applyToField places the images from the current value; without it the markers are removed", async () => {
  const writer: FieldWriter = { setFieldValue: vi.fn(async () => {}) };
  await applyToField(writer, "System.Description", "A\n[image 1]", "text", "html", '<p>x</p><img src="https://ado/a.png" onerror="x">');
  expect(writer.setFieldValue).toHaveBeenLastCalledWith("System.Description", 'A<br><img src="https://ado/a.png">');
  await applyToField(writer, "System.Description", "A\n[image 1]", "text", "html");
  expect(writer.setFieldValue).toHaveBeenLastCalledWith("System.Description", "A<br>");
});
