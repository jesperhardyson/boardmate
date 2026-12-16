import { ADO_API_VERSION } from "@boardmate/shared";
import { test, expect, vi } from "vitest";
import { remoteFieldWriter } from "./remote-field-writer";
import { t } from "../i18n/en-chat-lazy";

function jsonRes(status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => ({}) } as unknown as Response;
}

test("builds the correct URL/method/body/headers", async () => {
  let seenUrl = "";
  let seenInit: RequestInit | undefined;
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(url);
    seenInit = init;
    return jsonRes();
  });
  const writer = remoteFieldWriter({
    adoBaseUrl: "https://dev.azure.com/Contoso",
    projectId: "proj1",
    getToken: async () => "secret",
    fetchFn: fetchFn as unknown as typeof fetch,
  });
  await writer.setFieldValue(42, "System.Description", "new text", 3);

  expect(seenUrl).toBe(`https://dev.azure.com/Contoso/proj1/_apis/wit/workitems/42?api-version=${ADO_API_VERSION}`);
  expect(seenInit?.method).toBe("PATCH");
  expect(seenInit?.headers).toMatchObject({
    Authorization: "Bearer secret",
    "Content-Type": "application/json-patch+json",
  });
  // The revision from the read is tested FIRST, so a concurrent change isn't overwritten.
  expect(JSON.parse(seenInit?.body as string)).toEqual([
    { op: "test", path: "/rev", value: 3 },
    { op: "add", path: "/fields/System.Description", value: "new text" },
  ]);
  expect(seenUrl).not.toContain("secret");
});

test("throws an understandable error on a non-ok response", async () => {
  const fetchFn = vi.fn(async () => jsonRes(403));
  const writer = remoteFieldWriter({
    adoBaseUrl: "https://dev.azure.com/Contoso",
    projectId: "proj1",
    getToken: async () => "t",
    fetchFn: fetchFn as unknown as typeof fetch,
  });
  await expect(writer.setFieldValue(1, "System.Description", "x", 3)).rejects.toThrow("You don't have permission to this work item.");
});

// --- Safe append mode ---

import { appendFieldValue, applyFieldProposal, remoteFieldAccess, remoteFieldReader } from "./remote-field-writer";

test("remoteFieldReader reads the field's live value with the user's token", async () => {
  const fetchFn = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    ({ ok: true, status: 200, json: async () => ({ fields: { "System.Description": "<p>old</p>" } }) }) as unknown as Response,
  );
  const reader = remoteFieldReader({
    adoBaseUrl: "https://dev.azure.com/Contoso",
    projectId: "proj 1",
    getToken: async () => "secret",
    fetchFn: fetchFn as unknown as typeof fetch,
  });
  expect(await reader.getFieldValue(42, "System.Description")).toBe("<p>old</p>");
  const [url, init] = fetchFn.mock.calls[0]!;
  expect(String(url)).toBe(
    `https://dev.azure.com/Contoso/proj%201/_apis/wit/workitems/42?fields=System.Description&api-version=${ADO_API_VERSION}`,
  );
  expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer secret");
});

test("remoteFieldReader: an empty (missing) field gives an empty string, a non-ok response throws", async () => {
  const ok = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ fields: {} }) }) as unknown as Response);
  const deps = { adoBaseUrl: "https://a", projectId: "p", getToken: async () => "t" };
  expect(await remoteFieldReader({ ...deps, fetchFn: ok as unknown as typeof fetch }).getFieldValue(1, "System.Description")).toBe("");
  const bad = vi.fn(async () => jsonRes(404));
  await expect(
    remoteFieldReader({ ...deps, fetchFn: bad as unknown as typeof fetch }).getFieldValue(1, "System.Description"),
  ).rejects.toThrow("Work item #1 doesn't exist (or is in another project).");
});

test("appendFieldValue: <br> between existing content and the addition, no separator for an empty field", () => {
  expect(appendFieldValue("<div>old</div>", "new")).toBe("<div>old</div><br>new");
  expect(appendFieldValue("old text", "new")).toBe("old text<br>new");
  expect(appendFieldValue("", "new")).toBe("new");
  expect(appendFieldValue("   ", "new")).toBe("new");
});

/** Fake access: the read gives the live value and revision 7 (or throws). */
function fakeRw(live: string | Error) {
  return {
    readField: vi.fn(async (_id: number, _field: string) => {
      if (live instanceof Error) throw live;
      return { value: live, rev: 7 };
    }),
    readRev: vi.fn(async (_id: number) => {
      if (live instanceof Error) throw live;
      return 7;
    }),
    setFieldValue: vi.fn(async (_id: number, _field: string, _value: string | number, _rev: number) => {}),
  };
}

test("applyFieldProposal append: reads the live value and writes live + <br> + addition", async () => {
  const rw = fakeRw("<p>long existing text</p>");
  await applyFieldProposal(
    { workItemId: 2, field: "System.Description", newValue: "Anna was here", mode: "append" },
    rw,
  );
  expect(rw.readField).toHaveBeenCalledWith(2, "System.Description");
  expect(rw.setFieldValue).toHaveBeenCalledWith(2, "System.Description", "<p>long existing text</p><br>Anna was here", 7);
});

test("applyFieldProposal append: a failed read gives an error and NO write", async () => {
  const rw = fakeRw(new Error("couldn't read the field (500)"));
  await expect(
    applyFieldProposal({ workItemId: 2, field: "System.Description", newValue: "x", mode: "append" }, rw),
  ).rejects.toThrow("couldn't read the field (500)");
  expect(rw.setFieldValue).not.toHaveBeenCalled();
});

test("applyFieldProposal append: the addition is plain text — escaped and line-broken like shared's textToHtml", async () => {
  const rw = fakeRw("<p>old</p>");
  await applyFieldProposal(
    { workItemId: 2, field: "System.Description", newValue: 'line 1: a < b & "c"\nline 2 <script>', mode: "append" },
    rw,
  );
  expect(rw.setFieldValue).toHaveBeenCalledWith(
    2,
    "System.Description",
    "<p>old</p><br>line 1: a &lt; b &amp; &quot;c&quot;<br>line 2 &lt;script&gt;",
    7,
  );
});

test("applyFieldProposal append on an empty field: no leading <br> (G4)", async () => {
  const rw = fakeRw("");
  await applyFieldProposal({ workItemId: 2, field: "System.Description", newValue: "a\nb", mode: "append" }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(2, "System.Description", "a<br>b", 7);
});

test("applyFieldProposal: an unknown mode throws and writes NOTHING (G2)", async () => {
  const rw = fakeRw("old");
  await expect(
    applyFieldProposal(
      { workItemId: 2, field: "System.Description", newValue: "x", mode: "prepend" as never },
      rw,
    ),
  ).rejects.toThrow();
  expect(rw.readField).not.toHaveBeenCalled();
  expect(rw.setFieldValue).not.toHaveBeenCalled();
});

test("applyFieldProposal replace (and without mode) on HTML fields: newValue is plain text and written via textToHtml", async () => {
  for (const mode of ["replace", undefined] as const) {
    const rw = fakeRw("old");
    await applyFieldProposal({ workItemId: 3, field: "System.Description", newValue: "new", mode }, rw);
    expect(rw.setFieldValue).toHaveBeenCalledWith(3, "System.Description", "new", 7);
  }
});

test.each(["System.Description", "Microsoft.VSTS.Common.AcceptanceCriteria", "Microsoft.VSTS.TCM.ReproSteps"])(
  "replace on %s: line breaks become <br>, < and & are escaped (like the preview)",
  async (field) => {
    const rw = fakeRw("<p>old</p>");
    await applyFieldProposal({ workItemId: 3, field, newValue: "line 1: a < b & c\nline 2 <b>bold</b>", mode: "replace" }, rw);
    expect(rw.setFieldValue).toHaveBeenCalledWith(3, field, "line 1: a &lt; b &amp; c<br>line 2 &lt;b&gt;bold&lt;/b&gt;", 7);
  },
);

// --- Test round 4: the model's markdown becomes formatting in HTML fields ---

test("replace on HTML fields: bulleted list, numbered list, bold and paragraphs become HTML", async () => {
  const rw = fakeRw("<p>old</p>");
  const md = "As a user I want to **sign in**.\n\nCriteria:\n- Wrong password gives an *error*\n- Locked account\n\nSteps:\n1. Open\n2. Save";
  await applyFieldProposal({ workItemId: 3, field: "Microsoft.VSTS.Common.AcceptanceCriteria", newValue: md, rev: 4 }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(
    3,
    "Microsoft.VSTS.Common.AcceptanceCriteria",
    "<p>As a user I want to <strong>sign in</strong>.</p><p>Criteria:</p><ul><li>Wrong password gives an <em>error</em></li><li>Locked account</li></ul>" +
      "<p>Steps:</p><ol><li>Open</li><li>Save</li></ol>",
    4,
  );
});

test("append on HTML fields: only the addition is converted, existing HTML stays untouched", async () => {
  const rw = fakeRw("<div><b>Existing</b> <a href=\"https://x\">link</a></div>");
  await applyFieldProposal({ workItemId: 2, field: "System.Description", newValue: "- one\n- **two**", mode: "append" }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(
    2,
    "System.Description",
    "<div><b>Existing</b> <a href=\"https://x\">link</a></div><br><ul><li>one</li><li><strong>two</strong></li></ul>",
    7,
  );
});

test("XSS in markdown: escaped, only allowlisted tags without attributes are written", async () => {
  const rw = fakeRw("");
  await applyFieldProposal({ workItemId: 2, field: "System.Description", newValue: "- **<img src=x onerror=alert(1)>**\n- <script>x</script>" }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(
    2,
    "System.Description",
    "<ul><li><strong>&lt;img src=x onerror=alert(1)&gt;</strong></li><li>&lt;script&gt;x&lt;/script&gt;</li></ul>",
    7,
  );
});

test("image marker on its own line in markdown text: becomes a copy of the field's image", async () => {
  const rw = fakeRw('<p>old</p><img src="https://ado/a.png">');
  await applyFieldProposal({ workItemId: 2, field: "System.Description", newValue: "- item\n\n[image 1]\n\nEnd", rev: 5 }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(2, "System.Description", '<ul><li>item</li></ul><p><img src="https://ado/a.png"></p><p>End</p>', 5);
});

test("title (plain text) isn't converted: markdown stays as text", async () => {
  const rw = fakeRw("old");
  await applyFieldProposal({ workItemId: 2, field: "System.Title", newValue: "**New** title", rev: 3 }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(2, "System.Title", "**New** title", 3);
});

// --- understandable card errors on 404 and 401/403 ---

const errDeps = (status: number) => ({
  adoBaseUrl: "https://a",
  projectId: "p",
  getToken: async () => "t",
  fetchFn: vi.fn(async () => jsonRes(status)) as unknown as typeof fetch,
});

test.each([
  [404, "Work item #123 doesn't exist (or is in another project)."],
  [401, "You don't have permission to this work item."],
  [403, "You don't have permission to this work item."],
])("read and write: %i gives an understandable error", async (status, message) => {
  await expect(remoteFieldReader(errDeps(status)).getFieldValue(123, "System.Description")).rejects.toThrow(message);
  await expect(remoteFieldWriter(errDeps(status)).setFieldValue(123, "System.Description", "x", 3)).rejects.toThrow(message);
});

test("read and write: other errors keep the status code in the text", async () => {
  await expect(remoteFieldReader(errDeps(500)).getFieldValue(1, "System.Description")).rejects.toThrow(
    "couldn't read the field (500)",
  );
  await expect(remoteFieldWriter(errDeps(500)).setFieldValue(1, "System.Description", "x", 3)).rejects.toThrow(
    "couldn't write the field (500)",
  );
});

test("append to a work item that doesn't exist: the read gives the understandable error and nothing is written", async () => {
  const fetchFn = vi.fn(async () => jsonRes(404));
  const deps = { adoBaseUrl: "https://a", projectId: "p", getToken: async () => "t", fetchFn: fetchFn as unknown as typeof fetch };
  await expect(
    applyFieldProposal(
      { workItemId: 123, field: "System.Description", newValue: "x", mode: "append" },
      remoteFieldAccess(deps),
    ),
  ).rejects.toThrow("Work item #123 doesn't exist (or is in another project).");
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect((fetchFn.mock.calls[0] as unknown[])[1]).not.toMatchObject({ method: "PATCH" });
});

// --- title, tags, state, priority ---

test("remoteFieldReader: a number (Priority) is read as text", async () => {
  const ok = vi.fn(
    async () => ({ ok: true, status: 200, json: async () => ({ fields: { "Microsoft.VSTS.Common.Priority": 2 } }) }) as unknown as Response,
  );
  const deps = { adoBaseUrl: "https://a", projectId: "p", getToken: async () => "t", fetchFn: ok as unknown as typeof fetch };
  expect(await remoteFieldReader(deps).getFieldValue(1, "Microsoft.VSTS.Common.Priority")).toBe("2");
});

test("remoteFieldWriter: a number is written as a number in JSON Patch", async () => {
  const fetchFn = vi.fn(async (_u: string | URL | Request, _i?: RequestInit) => jsonRes(200));
  await remoteFieldWriter({ adoBaseUrl: "https://a", projectId: "p", getToken: async () => "t", fetchFn: fetchFn as unknown as typeof fetch })
    .setFieldValue(1, "Microsoft.VSTS.Common.Priority", 2, 3);
  expect(JSON.parse(String(fetchFn.mock.calls[0]![1]!.body))).toEqual([
    { op: "test", path: "/rev", value: 3 },
    { op: "add", path: "/fields/Microsoft.VSTS.Common.Priority", value: 2 },
  ]);
});

test("title replace: plain text is written as is, without textToHtml and without a read", async () => {
  const rw = fakeRw("old");
  await applyFieldProposal({ workItemId: 3, field: "System.Title", newValue: "a < b & c" }, rw);
  expect(rw.readField).not.toHaveBeenCalled();
  expect(rw.setFieldValue).toHaveBeenCalledWith(3, "System.Title", "a < b & c", 7);
});

test("title append: reads the live title and appends with a space", async () => {
  const rw = fakeRw("Sign in ");
  await applyFieldProposal({ workItemId: 3, field: "System.Title", newValue: "123", mode: "append" }, rw);
  expect(rw.readField).toHaveBeenCalledWith(3, "System.Title");
  expect(rw.setFieldValue).toHaveBeenCalledWith(3, "System.Title", "Sign in 123", 7);
});

test("title append over 255 characters together: understandable error and NO write", async () => {
  const rw = fakeRw("x".repeat(250));
  await expect(
    applyFieldProposal({ workItemId: 3, field: "System.Title", newValue: "123456", mode: "append" }, rw),
  ).rejects.toThrow(t("chat.titleTooLong"));
  expect(rw.setFieldValue).not.toHaveBeenCalled();
});

test("tags add: reads the live tags, keeps the others and writes with '; '", async () => {
  const rw = fakeRw("Backend;  Mobile");
  await applyFieldProposal({ workItemId: 4, field: "System.Tags", newValue: "Frontend", mode: "add" }, rw);
  expect(rw.readField).toHaveBeenCalledWith(4, "System.Tags");
  expect(rw.setFieldValue).toHaveBeenCalledWith(4, "System.Tags", "Backend; Mobile; Frontend", 7);
});

test("tags remove: case-insensitive, others untouched", async () => {
  const rw = fakeRw("Backend; frontend; Mobile");
  await applyFieldProposal({ workItemId: 4, field: "System.Tags", newValue: "Frontend", mode: "remove" }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(4, "System.Tags", "Backend; Mobile", 7);
});

test.each([
  ["add", "Backend; FRONTEND", "Tag Frontend is already on #4."],
  ["remove", "Backend", "Tag Frontend isn't on #4."],
] as const)("tags %s without effect: the card says so and NOTHING is written", async (mode, live, message) => {
  const rw = fakeRw(live);
  await expect(
    applyFieldProposal({ workItemId: 4, field: "System.Tags", newValue: "Frontend", mode }, rw),
  ).rejects.toThrow(message);
  expect(rw.setFieldValue).not.toHaveBeenCalled();
});

test("tags: special characters in the tag ($&) end up verbatim in the error", async () => {
  const rw = fakeRw("a$&b");
  await expect(
    applyFieldProposal({ workItemId: 4, field: "System.Tags", newValue: "a$&b", mode: "add" }, rw),
  ).rejects.toThrow("Tag a$&b is already on #4.");
});

test("tags: a failed read gives an error and NO write", async () => {
  const rw = fakeRw(new Error("couldn't read the field (500)"));
  await expect(
    applyFieldProposal({ workItemId: 4, field: "System.Tags", newValue: "x", mode: "add" }, rw),
  ).rejects.toThrow("couldn't read the field (500)");
  expect(rw.setFieldValue).not.toHaveBeenCalled();
});

test("state replace: writes the state name as is (ADO validates the transition)", async () => {
  const rw = fakeRw("New");
  await applyFieldProposal({ workItemId: 5, field: "System.State", newValue: "Active" }, rw);
  expect(rw.readField).not.toHaveBeenCalled();
  expect(rw.setFieldValue).toHaveBeenCalledWith(5, "System.State", "Active", 7);
});

test("priority replace: written as an integer", async () => {
  const rw = fakeRw("3");
  await applyFieldProposal({ workItemId: 5, field: "Microsoft.VSTS.Common.Priority", newValue: "1" }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(5, "Microsoft.VSTS.Common.Priority", 1, 7);
});

test.each([
  ["priority outside 1–4", { field: "Microsoft.VSTS.Common.Priority", newValue: "7" }],
  ["priority with append", { field: "Microsoft.VSTS.Common.Priority", newValue: "1", mode: "append" }],
  ["state with append", { field: "System.State", newValue: "Active", mode: "append" }],
  ["tag with replace", { field: "System.Tags", newValue: "x", mode: "replace" }],
  ["tag without mode", { field: "System.Tags", newValue: "x" }],
  ["tag with semicolon", { field: "System.Tags", newValue: "a;b", mode: "add" }],
  ["html with add", { field: "System.Description", newValue: "x", mode: "add" }],
  ["unknown field", { field: "System.History", newValue: "x" }],
  ["iteration with append", { field: "System.IterationPath", newValue: "P\\S6", mode: "append" }],
  ["empty area", { field: "System.AreaPath", newValue: " " }],
  ["assigned to with append", { field: "System.AssignedTo", newValue: "anna@x", mode: "append" }],
  ["assigned to over 256 characters", { field: "System.AssignedTo", newValue: "x".repeat(257) }],
  ["empty title", { field: "System.Title", newValue: "  " }],
])("invalid suggestion (%s) throws and writes NOTHING", async (_n, over) => {
  const rw = fakeRw("");
  await expect(applyFieldProposal({ workItemId: 5, ...over } as never, rw)).rejects.toThrow();
  expect(rw.readField).not.toHaveBeenCalled();
  expect(rw.readRev).not.toHaveBeenCalled();
  expect(rw.setFieldValue).not.toHaveBeenCalled();
});

// --- ADO's 400 message is shown ---

function writerWith(status: number, body: unknown) {
  const fetchFn = vi.fn(
    async () =>
      ({
        ok: false,
        status,
        json: async () => {
          if (body instanceof Error) throw body;
          return body;
        },
      }) as unknown as Response,
  );
  return remoteFieldWriter({ adoBaseUrl: "https://a", projectId: "p", getToken: async () => "t", fetchFn: fetchFn as unknown as typeof fetch });
}

test("400 with an ADO message: the error is the field's name + the message (State)", async () => {
  const msg = "TF401320: Rule Error for field State. Error code: Required, InvalidEmpty.";
  await expect(writerWith(400, { message: msg }).setFieldValue(5, "System.State", "Done", 3)).rejects.toThrow(
    `State: ${msg}`,
  );
});

test("400 with an ADO message applies to all fields (Priority, Description)", async () => {
  await expect(
    writerWith(400, { message: "TF51535: invalid value" }).setFieldValue(5, "Microsoft.VSTS.Common.Priority", 9, 3),
  ).rejects.toThrow("Priority: TF51535: invalid value");
  await expect(writerWith(400, { message: "x" }).setFieldValue(5, "System.Description", "y", 3)).rejects.toThrow(
    "Description: x",
  );
});

test("the 400 message is capped at 300 characters", async () => {
  const err = await writerWith(400, { message: "m".repeat(1000) })
    .setFieldValue(5, "System.State", "x", 3)
    .catch((e: Error) => e);
  expect((err as Error).message).toBe(`State: ${"m".repeat(300)}…`);
});

test.each([
  ["no message", {}],
  ["message that isn't text", { message: { x: 1 } }],
  ["empty message", { message: "  " }],
  ["invalid JSON", new Error("no json")],
])("400 without a usable message (%s): the patch carries the rev test → 'The work item changed'", async (_n, body) => {
  await expect(writerWith(400, body).setFieldValue(5, "System.State", "x", 3)).rejects.toThrow(t("chat.itemChanged"));
});

test("other statuses never read the message", async () => {
  await expect(writerWith(500, { message: "internal detail" }).setFieldValue(5, "System.State", "x", 3)).rejects.toThrow(
    "couldn't write the field (500)",
  );
});

// --- assigned to ---

test("assigned to: uniqueName is written as is as a JSON Patch add on /fields/System.AssignedTo, without a read", async () => {
  const rw = fakeRw("");
  await applyFieldProposal({ workItemId: 5, field: "System.AssignedTo", newValue: "anna@contoso.com" }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(5, "System.AssignedTo", "anna@contoso.com", 7);
  expect(rw.readField).not.toHaveBeenCalled();
});

test("unassign: an empty string is written (not verified live against ADO)", async () => {
  const rw = fakeRw("");
  await applyFieldProposal({ workItemId: 5, field: "System.AssignedTo", newValue: "" }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(5, "System.AssignedTo", "", 7);
});

test("assigned to: the patch from the writer", async () => {
  const fetchFn = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => jsonRes());
  const writer = remoteFieldWriter({ adoBaseUrl: "https://a", projectId: "p", getToken: async () => "t", fetchFn: fetchFn as unknown as typeof fetch });
  await applyFieldProposal(
    { workItemId: 5, field: "System.AssignedTo", newValue: "anna@contoso.com" },
    { readField: vi.fn(), readRev: async () => 3, setFieldValue: writer.setFieldValue },
  );
  expect(JSON.parse(String(fetchFn.mock.calls[0]![1]!.body))).toEqual([
    { op: "test", path: "/rev", value: 3 },
    { op: "add", path: "/fields/System.AssignedTo", value: "anna@contoso.com" },
  ]);
});

test("assigned to: ADO's 400 is shown with the field name Assigned to", async () => {
  await expect(
    writerWith(400, { message: "TF401320: unknown identity" }).setFieldValue(5, "System.AssignedTo", "x@y", 3),
  ).rejects.toThrow("Assigned to: TF401320: unknown identity");
});

test("remoteFieldReader: an identity object (Assigned to) is read as displayName; without displayName → uniqueName", async () => {
  const deps = { adoBaseUrl: "https://a", projectId: "p", getToken: async () => "t" };
  const withValue = (v: unknown) =>
    vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ fields: { "System.AssignedTo": v } }) }) as unknown as Response);
  const read = (v: unknown) =>
    remoteFieldReader({ ...deps, fetchFn: withValue(v) as unknown as typeof fetch }).getFieldValue(1, "System.AssignedTo");
  expect(await read({ displayName: "Asa Oberg", uniqueName: "asa@contoso.com", id: "g" })).toBe("Asa Oberg");
  expect(await read({ uniqueName: "asa@contoso.com" })).toBe("asa@contoso.com");
  await expect(read({ id: "g" })).rejects.toThrow("unexpected value");
});

// --- iteration/area and links ---

import { applyLink } from "./remote-field-writer";

test("iteration/area: the path is written as is to /fields/<field>, no read", async () => {
  const rw = fakeRw("");
  await applyFieldProposal({ workItemId: 5, field: "System.IterationPath", newValue: " P\\Sprint 6 " }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(5, "System.IterationPath", "P\\Sprint 6", 7);
  await applyFieldProposal({ workItemId: 5, field: "System.AreaPath", newValue: "P\\Web" }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(5, "System.AreaPath", "P\\Web", 7);
  expect(rw.readField).not.toHaveBeenCalled();
});

const ORG = "https://dev.azure.com/Contoso";
const relUrl = (id: number) => `${ORG}/_apis/wit/workItems/${id}`;

function linkFetch(
  relations: { rel: string; url: string }[],
  opts: { getStatus?: number; patchStatus?: number; patchBody?: unknown; getBody?: () => unknown } = {},
) {
  return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      const status = opts.patchStatus ?? 200;
      return { ok: status < 300, status, json: async () => opts.patchBody ?? {} } as unknown as Response;
    }
    const status = opts.getStatus ?? 200;
    return { ok: status < 300, status, json: async () => (opts.getBody ? opts.getBody() : { id: 2, rev: 9, relations }) } as unknown as Response;
  });
}

const linkDeps = (fetchFn: ReturnType<typeof vi.fn>) => ({
  adoBaseUrl: ORG,
  projectId: "proj 1",
  getToken: async () => "secret",
  fetchFn: fetchFn as unknown as typeof fetch,
});

const patchesOf = (fetchFn: ReturnType<typeof vi.fn>) =>
  fetchFn.mock.calls
    .filter((c) => ((c as unknown[])[1] as RequestInit | undefined)?.method === "PATCH")
    .map((c) => ({ url: String((c as unknown[])[0]), ops: JSON.parse(String(((c as unknown[])[1] as RequestInit).body)) }));

test("link (add): the relation is added on the source with a URL from adoBaseUrl and the encoded project ID — no read", async () => {
  const fetchFn = linkFetch([]);
  await applyLink({ sourceId: 2, targetId: 7, type: "child", action: "add" }, linkDeps(fetchFn));
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(patchesOf(fetchFn)).toEqual([
    {
      url: `${ORG}/proj%201/_apis/wit/workitems/2?api-version=${ADO_API_VERSION}`,
      ops: [
        {
          op: "add",
          path: "/relations/-",
          value: { rel: "System.LinkTypes.Hierarchy-Forward", url: `${ORG}/proj%201/_apis/wit/workItems/7` },
        },
      ],
    },
  ]);
  const init = (fetchFn.mock.calls[0] as unknown[])[1] as RequestInit;
  expect(init.headers).toMatchObject({ Authorization: "Bearer secret", "Content-Type": "application/json-patch+json" });
});

test("link parent/related uses Hierarchy-Reverse and Related respectively", async () => {
  for (const [type, rel] of [
    ["parent", "System.LinkTypes.Hierarchy-Reverse"],
    ["related", "System.LinkTypes.Related"],
  ] as const) {
    const fetchFn = linkFetch([]);
    await applyLink({ sourceId: 2, targetId: 7, type, action: "add" }, linkDeps(fetchFn));
    expect(patchesOf(fetchFn)[0].ops[0].value.rel).toBe(rel);
  }
});

test("remove: the index and rev are read at approval; test ops on /rev and /relations/<i>/url before remove", async () => {
  const relations = [
    { rel: "System.LinkTypes.Hierarchy-Reverse", url: relUrl(1) },
    { rel: "System.LinkTypes.Related", url: relUrl(7) },
    { rel: "ArtifactLink", url: "vstfs:///Git/Commit/abc" },
    { rel: "System.LinkTypes.Hierarchy-Forward", url: relUrl(70) },
    { rel: "System.LinkTypes.Hierarchy-Forward", url: relUrl(7) },
  ];
  const fetchFn = linkFetch(relations);
  await applyLink({ sourceId: 2, targetId: 7, type: "child", action: "remove" }, linkDeps(fetchFn));
  expect(String((fetchFn.mock.calls[0] as unknown[])[0])).toBe(
    `${ORG}/proj%201/_apis/wit/workitems/2?$expand=relations&api-version=${ADO_API_VERSION}`,
  );
  expect(patchesOf(fetchFn)[0].ops).toEqual([
    { op: "test", path: "/rev", value: 9 },
    { op: "test", path: "/relations/4/url", value: relUrl(7) },
    { op: "remove", path: "/relations/4" },
  ]);
});

test("remove: the link no longer exists → error, no write", async () => {
  const fetchFn = linkFetch([{ rel: "System.LinkTypes.Related", url: relUrl(7) }]);
  await expect(applyLink({ sourceId: 2, targetId: 7, type: "child", action: "remove" }, linkDeps(fetchFn))).rejects.toThrow(
    t("chat.linkMissing"),
  );
  expect(patchesOf(fetchFn)).toEqual([]);
});

test("remove: the read fails → understandable error, no write", async () => {
  const fetchFn = linkFetch([], { getStatus: 404 });
  await expect(applyLink({ sourceId: 2, targetId: 7, type: "related", action: "remove" }, linkDeps(fetchFn))).rejects.toThrow("#2");
  expect(patchesOf(fetchFn)).toEqual([]);
});

test("ADO's 400 message is shown for the link", async () => {
  const fetchFn = linkFetch([], { patchStatus: 400, patchBody: { message: "The relation already exists." } });
  await expect(applyLink({ sourceId: 2, targetId: 7, type: "related", action: "add" }, linkDeps(fetchFn))).rejects.toThrow(
    "Link: The relation already exists.",
  );
});

test("an invalid link suggestion (self-link, unknown type) throws and doesn't call ADO", async () => {
  const fetchFn = linkFetch([]);
  for (const bad of [
    { sourceId: 2, targetId: 2, type: "child", action: "add" },
    { sourceId: 2, targetId: 7, type: "duplicate", action: "add" },
  ]) {
    await expect(applyLink(bad as never, linkDeps(fetchFn))).rejects.toThrow();
  }
  expect(fetchFn).not.toHaveBeenCalled();
});

test("remove: a response that isn't JSON (or lacks rev) → clear error, no write", async () => {
  for (const getBody of [
    () => {
      throw new SyntaxError("Unexpected token <");
    },
    () => ({ id: 2, relations: [{ rel: "System.LinkTypes.Related", url: relUrl(7) }] }),
  ]) {
    const fetchFn = linkFetch([], { getBody });
    await expect(applyLink({ sourceId: 2, targetId: 7, type: "related", action: "remove" }, linkDeps(fetchFn))).rejects.toThrow(
      t("chat.linkReadFailed"),
    );
    expect(patchesOf(fetchFn)).toEqual([]);
  }
});

test("remove: 400 from ADO (for example a failed test op) → 'The links changed after the suggestion'", async () => {
  const fetchFn = linkFetch([{ rel: "System.LinkTypes.Related", url: relUrl(7) }], {
    patchStatus: 400,
    patchBody: { message: "Test operation failed" },
  });
  await expect(applyLink({ sourceId: 2, targetId: 7, type: "related", action: "remove" }, linkDeps(fetchFn))).rejects.toThrow(
    "The links changed after the suggestion — nothing was changed. Try again.",
  );
});

// --- revision check (test on /rev) on every field write ---

test("the changed text is the agreed one", () => {
  expect(t("chat.itemChanged")).toBe("The work item changed in Azure DevOps after the suggestion — nothing was written. Try again.");
});

/** ADO fake: GET gives the field and `rev`, PATCH gives `patchStatus`. */
function revFetch(
  fields: Record<string, unknown>,
  opts: { rev?: unknown; getStatus?: number; patchStatus?: number; patchBody?: unknown } = {},
) {
  return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      const status = opts.patchStatus ?? 200;
      return { ok: status < 300, status, json: async () => opts.patchBody ?? {} } as unknown as Response;
    }
    const status = opts.getStatus ?? 200;
    const rev = "rev" in opts ? opts.rev : 12;
    return { ok: status < 300, status, json: async () => ({ id: 5, rev, fields }) } as unknown as Response;
  });
}

const revDeps = (fetchFn: ReturnType<typeof vi.fn>) => ({
  adoBaseUrl: "https://a",
  projectId: "p",
  getToken: async () => "t",
  fetchFn: fetchFn as unknown as typeof fetch,
});

const PER_KIND = [
  ["html replace", { field: "System.Description", newValue: "new" }, { "System.Description": "<p>g</p>" }],
  ["html append", { field: "System.Description", newValue: "new", mode: "append" }, { "System.Description": "<p>g</p>" }],
  ["title replace", { field: "System.Title", newValue: "New title" }, { "System.Title": "Old" }],
  ["title append", { field: "System.Title", newValue: "2", mode: "append" }, { "System.Title": "Old" }],
  ["tag add", { field: "System.Tags", newValue: "New", mode: "add" }, { "System.Tags": "A" }],
  ["tag remove", { field: "System.Tags", newValue: "A", mode: "remove" }, { "System.Tags": "A; B" }],
  ["state", { field: "System.State", newValue: "Active" }, {}],
  ["priority", { field: "Microsoft.VSTS.Common.Priority", newValue: "2" }, {}],
  ["assigned to", { field: "System.AssignedTo", newValue: "anna@contoso.com" }, {}],
  ["iteration", { field: "System.IterationPath", newValue: "P\\S6" }, {}],
  ["area", { field: "System.AreaPath", newValue: "P\\Web" }, {}],
] as const;

test.each(PER_KIND)("%s: the revision is read at approval and the test on /rev goes FIRST in the patch", async (_n, over, fields) => {
  const fetchFn = revFetch(fields);
  await applyFieldProposal({ workItemId: 5, ...over } as never, remoteFieldAccess(revDeps(fetchFn)));
  const calls = fetchFn.mock.calls as unknown as [string, RequestInit | undefined][];
  expect(calls).toHaveLength(2);
  expect(calls[0][1]?.method).toBeUndefined(); // the read first
  expect(calls[1][1]?.method).toBe("PATCH");
  const ops = JSON.parse(String(calls[1][1]!.body)) as { op: string; path: string; value?: unknown }[];
  expect(ops[0]).toEqual({ op: "test", path: "/rev", value: 12 });
  expect(ops).toHaveLength(2);
  expect(ops[1]).toMatchObject({ op: "add", path: `/fields/${over.field}` });
});

test.each(PER_KIND)("%s: 400 on the patch with the rev test → 'The work item changed', nothing else is written", async (_n, over, fields) => {
  const fetchFn = revFetch(fields, { patchStatus: 400, patchBody: { message: "Test operation failed for path /rev" } });
  await expect(applyFieldProposal({ workItemId: 5, ...over } as never, remoteFieldAccess(revDeps(fetchFn)))).rejects.toThrow(
    t("chat.itemChanged"),
  );
  expect(fetchFn).toHaveBeenCalledTimes(2);
});

test.each(PER_KIND)("%s: failed read → error and NO write", async (_n, over, fields) => {
  const fetchFn = revFetch(fields, { getStatus: 500 });
  await expect(applyFieldProposal({ workItemId: 5, ...over } as never, remoteFieldAccess(revDeps(fetchFn)))).rejects.toThrow(
    "(500)",
  );
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect((fetchFn.mock.calls[0] as unknown[])[1]).not.toMatchObject({ method: "PATCH" });
});

test.each([
  ["missing", undefined],
  ["not a number", "12"],
  ["zero", 0],
  ["decimal", 1.5],
])("revision %s in the read → error and NO write", async (_n, rev) => {
  for (const over of [
    { field: "System.State", newValue: "Active" },
    { field: "System.Description", newValue: "x", mode: "append" },
  ]) {
    const fetchFn = revFetch({ "System.Description": "" }, { rev });
    await expect(applyFieldProposal({ workItemId: 5, ...over } as never, remoteFieldAccess(revDeps(fetchFn)))).rejects.toThrow(
      t("chat.revReadFailed"),
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  }
});

test("kinds without a value read make ONE extra GET (only the revision) to the right work item", async () => {
  const fetchFn = revFetch({});
  await applyFieldProposal({ workItemId: 5, field: "System.State", newValue: "Active" }, remoteFieldAccess(revDeps(fetchFn)));
  expect(String((fetchFn.mock.calls[0] as unknown[])[0])).toBe(
    `https://a/p/_apis/wit/workitems/5?fields=System.Rev&api-version=${ADO_API_VERSION}`,
  );
});

test("the move card: each row reads ITS revision at write time", async () => {
  let rev = 20;
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === "PATCH") return jsonRes(200);
    const id = Number(/workitems\/(\d+)/.exec(String(url))![1]);
    return { ok: true, status: 200, json: async () => ({ id, rev: rev++ }) } as unknown as Response;
  });
  const access = remoteFieldAccess(revDeps(fetchFn));
  for (const id of [7, 8]) {
    await applyFieldProposal({ workItemId: id, field: "System.IterationPath", newValue: "P\\S6" }, access);
  }
  const calls = fetchFn.mock.calls as unknown as [string, RequestInit | undefined][];
  expect(calls.map(([u, i]) => `${i?.method ?? "GET"} ${/workitems\/(\d+)/.exec(u)![1]}`)).toEqual([
    "GET 7",
    "PATCH 7",
    "GET 8",
    "PATCH 8",
  ]);
  expect(JSON.parse(String(calls[1][1]!.body))[0]).toEqual({ op: "test", path: "/rev", value: 20 });
  expect(JSON.parse(String(calls[3][1]!.body))[0]).toEqual({ op: "test", path: "/rev", value: 21 });
});

test.each([409, 412])("%i on the write → 'The work item changed'", async (status) => {
  await expect(writerWith(status, {}).setFieldValue(5, "System.State", "x", 3)).rejects.toThrow(t("chat.itemChanged"));
});

test("400 with ADO's validation message (not the rev test) is still shown with the field's name", async () => {
  await expect(
    writerWith(400, { message: "TF401320: Rule Error for field State." }).setFieldValue(5, "System.State", "x", 3),
  ).rejects.toThrow("State: TF401320: Rule Error for field State.");
});

test.each([
  "Test operation failed",
  "TF26071: This work item has been changed by someone else since you opened it.",
  "The value at /rev does not match",
])("400 with a rev/test message (%s) → 'The work item changed'", async (message) => {
  await expect(writerWith(400, { message }).setFieldValue(5, "System.State", "x", 3)).rejects.toThrow(t("chat.itemChanged"));
});

// --- 429 from ADO ---

test("429 on read and write: 'Azure DevOps is throttling requests' — nothing was written", async () => {
  const msg = "Azure DevOps is throttling requests right now — nothing was written. Try again in a moment.";
  expect(t("chat.throttled")).toBe(msg);
  await expect(remoteFieldReader(errDeps(429)).getFieldValue(1, "System.State")).rejects.toThrow(msg);
  await expect(remoteFieldWriter(errDeps(429)).setFieldValue(1, "System.State", "x", 3)).rejects.toThrow(msg);
  const fetchFn = revFetch({}, { getStatus: 429 });
  await expect(
    applyFieldProposal({ workItemId: 5, field: "System.State", newValue: "Active" }, remoteFieldAccess(revDeps(fetchFn))),
  ).rejects.toThrow(msg);
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

// --- the token never follows a redirect ---

test("every ADO call (read, field write, link) has redirect: 'error'", async () => {
  const fetchFn = revFetch({ "System.Tags": "A" });
  await applyFieldProposal({ workItemId: 5, field: "System.Tags", newValue: "B", mode: "add" }, remoteFieldAccess(revDeps(fetchFn)));
  await remoteFieldReader(revDeps(fetchFn)).getFieldValue(5, "System.State");
  const lf = linkFetch([{ rel: "System.LinkTypes.Related", url: relUrl(7) }]);
  await applyLink({ sourceId: 2, targetId: 7, type: "related", action: "remove" }, linkDeps(lf));
  await applyLink({ sourceId: 2, targetId: 8, type: "related", action: "add" }, linkDeps(lf));
  const inits = [...fetchFn.mock.calls, ...lf.mock.calls].map((c) => (c as unknown[])[1] as RequestInit | undefined);
  expect(inits).toHaveLength(6);
  for (const init of inits) expect(init?.redirect).toBe("error");
});

test("a redirect (fetch throws) gives an error and no write", async () => {
  const fetchFn = vi.fn(async () => {
    throw new TypeError("unexpected redirect");
  });
  await expect(
    applyFieldProposal({ workItemId: 5, field: "System.State", newValue: "Active" }, remoteFieldAccess(revDeps(fetchFn))),
  ).rejects.toThrow();
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

// --- Narrow conflict classification ---

test.each([
  ["the Test Result field", "TF401320: Rule Error for field Test Result. Error code: Required, InvalidEmpty."],
  ["the Ready for Test state", "TF401320: The field 'State' contains the value 'Ready for Test' that is not in the list of supported values"],
  ["the path Project\\Test", "TF401347: Invalid tree name given for work item -1, field 'System.AreaPath': Project\\Test"],
  ["the word revision in a rule", "Rule Error: revision notes are required"],
])("400 with a rule error (%s) shows ADO's message, not 'changed'", async (_n, message) => {
  const err = (await writerWith(400, { message, typeKey: "RuleValidationException" })
    .setFieldValue(5, "System.State", "x", 3)
    .catch((e: Error) => e)) as Error;
  expect(err.message).toBe(`State: ${message}`);
  expect(err.message).not.toBe(t("chat.itemChanged"));
});

test.each([
  ["typeKey", { typeKey: "TestPatchOperationFailedException", message: "An unknown error" }],
  ["typeName", { typeName: "Microsoft.VisualStudio.Services.WebApi.Patch.TestPatchOperationFailedException, …", message: "x" }],
])("400 with a conflict by %s → 'The work item changed'", async (_n, body) => {
  await expect(writerWith(400, body).setFieldValue(5, "System.State", "x", 3)).rejects.toThrow(t("chat.itemChanged"));
});

test("400 whose message mentions /rev → 'The work item changed'", async () => {
  await expect(
    writerWith(400, { message: "The value at path /rev is 13, expected 12" }).setFieldValue(5, "System.State", "x", 3),
  ).rejects.toThrow(t("chat.itemChanged"));
});

// --- Final review K8: 400 on removal is classified like field writes ---

const removeWith = (patchStatus: number, patchBody: unknown) =>
  applyLink(
    { sourceId: 2, targetId: 7, type: "related", action: "remove" },
    linkDeps(linkFetch([{ rel: "System.LinkTypes.Related", url: relUrl(7) }], { patchStatus, patchBody })),
  );

test.each([
  ["typeKey", { message: "x", typeKey: "TestPatchOperationFailedException" }],
  ["/rev in the message", { message: "The value at path /rev is 13, expected 12" }],
  ["no message", {}],
])("remove: 400 with a conflict (%s) → 'The links changed'", async (_n, body) => {
  await expect(removeWith(400, body)).rejects.toThrow(t("chat.linkChanged"));
});

test("remove: 400 with another ADO message is shown with 'Link:' first, not 'changed'", async () => {
  const err = (await removeWith(400, { message: "TF401320: Rule Error for field Related.", typeKey: "RuleValidationException" }).catch(
    (e: Error) => e,
  )) as Error;
  expect(err.message).toBe("Link: TF401320: Rule Error for field Related.");
});

test("remove: 409/412 → 'The links changed'", async () => {
  await expect(removeWith(409, {})).rejects.toThrow(t("chat.linkChanged"));
  await expect(removeWith(412, {})).rejects.toThrow(t("chat.linkChanged"));
});

// --- Final review K3: the revision from the read when the card was shown ---

test("readCurrent: the value and the revision; without a valid revision only the value", async () => {
  const reader = remoteFieldReader(revDeps(revFetch({ "System.State": "Active" })));
  expect(await reader.readCurrent(5, "System.State")).toEqual({ value: "Active", rev: 12 });
  const noRev = remoteFieldReader(revDeps(revFetch({ "System.State": "Active" }, { rev: undefined })));
  expect(await noRev.readCurrent(5, "System.State")).toEqual({ value: "Active", rev: undefined });
});

test.each(PER_KIND.filter(([n]) => !/append|tag/.test(n)))(
  "%s: the suggestion's stored rev is used for the test on /rev — no new read",
  async (_n, over, fields) => {
    const fetchFn = revFetch(fields);
    await applyFieldProposal({ workItemId: 5, ...over, rev: 7 } as never, remoteFieldAccess(revDeps(fetchFn)));
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit | undefined][];
    expect(calls).toHaveLength(1);
    expect(calls[0][1]?.method).toBe("PATCH");
    expect(JSON.parse(String(calls[0][1]!.body))[0]).toEqual({ op: "test", path: "/rev", value: 7 });
  },
);

test.each(PER_KIND.filter(([n]) => /append|tag/.test(n)))(
  "%s: the stored rev is ignored — the live value and its revision are read at approval",
  async (_n, over, fields) => {
    const fetchFn = revFetch(fields);
    await applyFieldProposal({ workItemId: 5, ...over, rev: 7 } as never, remoteFieldAccess(revDeps(fetchFn)));
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit | undefined][];
    expect(calls).toHaveLength(2);
    expect(JSON.parse(String(calls[1][1]!.body))[0]).toEqual({ op: "test", path: "/rev", value: 12 });
  },
);

test("an invalid stored rev (0, decimal) → read at approval as before", async () => {
  for (const rev of [0, 1.5, -3]) {
    const fetchFn = revFetch({});
    await applyFieldProposal({ workItemId: 5, field: "System.State", newValue: "Active", rev } as never, remoteFieldAccess(revDeps(fetchFn)));
    expect(fetchFn).toHaveBeenCalledTimes(2);
  }
});

// --- Final review K4: uncertain write for addition kinds ---

const networkFetch = (fields: Record<string, unknown>) =>
  vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === "PATCH") throw new TypeError("Failed to fetch");
    return { ok: true, status: 200, json: async () => ({ id: 5, rev: 12, fields }) } as unknown as Response;
  });

test.each(PER_KIND.filter(([n]) => /append|tag add/.test(n)))(
  "%s: network error on the patch → 'may have been saved', marked as uncertain",
  async (_n, over, fields) => {
    const err = (await applyFieldProposal({ workItemId: 5, ...over } as never, remoteFieldAccess(revDeps(networkFetch(fields)))).catch(
      (e: Error) => e,
    )) as Error & { uncertain?: boolean };
    expect(err.message).toBe("The change may have been saved — check the work item before you try again.");
    expect(err.uncertain).toBe(true);
  },
);

test.each(PER_KIND.filter(([n]) => !/append|tag add/.test(n)))(
  "%s: a network error on the patch isn't uncertain (a retry is protected by /rev or is idempotent)",
  async (_n, over, fields) => {
    const err = (await applyFieldProposal({ workItemId: 5, ...over } as never, remoteFieldAccess(revDeps(networkFetch(fields)))).catch(
      (e: Error) => e,
    )) as Error & { uncertain?: boolean };
    expect(err.uncertain).toBeUndefined();
  },
);

test("addition: an HTTP error (500) on the patch isn't uncertain", async () => {
  const fetchFn = revFetch({ "System.Description": "<p>g</p>" }, { patchStatus: 500 });
  const err = (await applyFieldProposal(
    { workItemId: 5, field: "System.Description", newValue: "x", mode: "append" },
    remoteFieldAccess(revDeps(fetchFn)),
  ).catch((e: Error) => e)) as Error & { uncertain?: boolean };
  expect(err.uncertain).toBeUndefined();
  expect(err.message).toContain("(500)");
});

test("addition: an error when getting the token (before the patch) isn't uncertain", async () => {
  let calls = 0;
  const deps = { ...revDeps(revFetch({ "System.Description": "" })), getToken: async () => (calls++ === 0 ? "t" : Promise.reject(new Error("token"))) };
  const err = (await applyFieldProposal(
    { workItemId: 5, field: "System.Description", newValue: "x", mode: "append" },
    remoteFieldAccess(deps),
  ).catch((e: Error) => e)) as Error & { uncertain?: boolean };
  expect(err.uncertain).toBeUndefined();
});

test("setFieldValue returns the work item as it became from the PATCH response (title, type, state)", async () => {
  const body = { id: 42, fields: { "System.Title": "New title", "System.WorkItemType": "Bug", "System.State": "Active" } };
  const fetchFn = vi.fn(async () => ({ ok: true, status: 200, json: async () => body }) as unknown as Response);
  const writer = remoteFieldWriter({ adoBaseUrl: "https://x", projectId: "p", getToken: async () => "t", fetchFn: fetchFn as unknown as typeof fetch });
  await expect(writer.setFieldValue(42, "System.Title", "New title", 3)).resolves.toEqual({
    id: 42,
    title: "New title",
    type: "Bug",
    state: "Active",
  });
});

test("setFieldValue without a readable response gives null (the write still counts as successful)", async () => {
  const fetchFn = vi.fn(async () => ({ ok: true, status: 200, json: async () => { throw new Error("no json"); } }) as unknown as Response);
  const writer = remoteFieldWriter({ adoBaseUrl: "https://x", projectId: "p", getToken: async () => "t", fetchFn: fetchFn as unknown as typeof fetch });
  await expect(writer.setFieldValue(42, "System.Title", "x", 3)).resolves.toBeNull();
});

// --- Field mapping: custom fields ---

import { applyCustomField } from "./remote-field-writer";

const custom = (over: Record<string, unknown>) => ({
  workItemId: 4,
  field: "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d",
  fieldName: "Field",
  mode: "replace",
  ...over,
});

test("applyCustomField: numbers are written as numbers, dates as ISO, yes/no as boolean, pick in ADO's casing", async () => {
  const rw = fakeRw("");
  await applyCustomField(custom({ kind: "number", newValue: "2.5" }) as never, rw);
  await applyCustomField(custom({ kind: "date", newValue: "2026-11-01" }) as never, rw);
  await applyCustomField(custom({ kind: "bool", newValue: "yes" }) as never, rw);
  await applyCustomField(custom({ kind: "pick", newValue: "should", allowed: ["Must", "Should"] }) as never, rw);
  expect((rw.setFieldValue as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[2])).toEqual([2.5, "2026-11-01T00:00:00.000Z", true, "Should"]);
  expect(rw.readRev).toHaveBeenCalledTimes(4);
});

test("applyCustomField: an HTML addition reads the live value; an invalid value writes nothing", async () => {
  const rw = fakeRw("<p>existing</p>");
  await applyCustomField(custom({ kind: "html", newValue: "more", mode: "append" }) as never, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(4, "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d", "<p>existing</p><br>more", 7);
  const rw2 = fakeRw("");
  await expect(applyCustomField(custom({ kind: "number", newValue: "lots" }) as never, rw2)).rejects.toThrow();
  expect(rw2.setFieldValue).not.toHaveBeenCalled();
});

test("applyCustomField: markdown becomes HTML in custom HTML fields (replace and append); multiline text stays text", async () => {
  const field = "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d";
  const rw = fakeRw("<p>existing</p>");
  await applyCustomField(custom({ kind: "html", newValue: "- a\n- **b**" }) as never, rw);
  expect(rw.setFieldValue).toHaveBeenLastCalledWith(4, field, "<ul><li>a</li><li><strong>b</strong></li></ul>", 7);
  await applyCustomField(custom({ kind: "html", newValue: "1. x", mode: "append" }) as never, rw);
  expect(rw.setFieldValue).toHaveBeenLastCalledWith(4, field, "<p>existing</p><br><ol><li>x</li></ol>", 7);
  await applyCustomField(custom({ kind: "html", newValue: "Text\n\n[image 1]" }) as never, rw);
  expect(rw.setFieldValue).toHaveBeenLastCalledWith(4, field, "<p>Text</p><p></p>", 7);
  await applyCustomField(custom({ kind: "multiline", newValue: "- a\n- **b**" }) as never, rw);
  expect(rw.setFieldValue).toHaveBeenLastCalledWith(4, field, "- a\n- **b**", 7);
});

test("applyCustomField replace: tests the card's revision (no new read), so a change since the card read it writes nothing", async () => {
  const rw = fakeRw("");
  await applyCustomField({ ...custom({ kind: "number", newValue: "3" }), rev: 5 } as never, rw);
  expect(rw.readRev).not.toHaveBeenCalled();
  expect(rw.setFieldValue).toHaveBeenCalledWith(4, "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d", 3, 5);
});

test("applyCustomField replace: an invalid card revision is ignored and a new one is read", async () => {
  const rw = fakeRw("");
  await applyCustomField({ ...custom({ kind: "number", newValue: "3" }), rev: -1 } as never, rw);
  expect(rw.readRev).toHaveBeenCalledTimes(1);
  expect(rw.setFieldValue).toHaveBeenCalledWith(4, "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d", 3, 7);
});

test("applyFieldProposal replace with image markers: reads the field and inserts the original images, tests the card's revision", async () => {
  const rw = fakeRw('<p>old</p><img src="https://ado/_apis/wit/attachments/1?fileName=a.png" onerror="x"><img src="https://ado/b.png">');
  await applyFieldProposal({ workItemId: 2, field: "System.Description", newValue: "New\n[image 2]\n[image 7]", rev: 5 }, rw);
  expect(rw.readField).toHaveBeenCalledWith(2, "System.Description");
  // The card's revision (5) applies, not the read's (7): if the field changed since the card read it, nothing is written.
  expect(rw.setFieldValue).toHaveBeenCalledWith(2, "System.Description", 'New<br><img src="https://ado/b.png"><br>', 5);
});

test("applyFieldProposal replace with image markers without the card's revision (plan, bulk change): the markers are removed", async () => {
  const rw = fakeRw('<img src="https://ado/a.png">');
  await applyFieldProposal({ workItemId: 2, field: "System.Description", newValue: "New\n[image 1]" }, rw);
  expect(rw.readField).not.toHaveBeenCalled();
  expect(rw.setFieldValue).toHaveBeenCalledWith(2, "System.Description", "New<br>", 7);
});

test("applyFieldProposal append: markers in the addition are removed", async () => {
  const rw = fakeRw("<p>old</p>");
  await applyFieldProposal({ workItemId: 2, field: "System.Description", newValue: "Addition [image 1]", mode: "append" }, rw);
  expect(rw.setFieldValue).toHaveBeenCalledWith(2, "System.Description", "<p>old</p><br>Addition ", 7);
});

test("applyFieldProposal replace without markers doesn't read the field (as before)", async () => {
  const rw = fakeRw("<p>x</p>");
  await applyFieldProposal({ workItemId: 2, field: "System.Description", newValue: "New", rev: 5 }, rw);
  expect(rw.readField).not.toHaveBeenCalled();
  expect(rw.setFieldValue).toHaveBeenCalledWith(2, "System.Description", "New", 5);
});

// --- Test steps (T1–T2): a rev-tested write that returns the new revision (for Undo) ---

import { writeFieldTested } from "./remote-field-writer";

test("writeFieldTested patches with test on /rev first and returns the new revision", async () => {
  const fetchFn = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    ({ ok: true, status: 200, json: async () => ({ id: 62, rev: 9 }) }) as unknown as Response,
  );
  const deps = { adoBaseUrl: "https://dev.azure.com/Contoso", projectId: "proj1", getToken: async () => "tok", fetchFn: fetchFn as unknown as typeof fetch };
  expect(await writeFieldTested(deps, 62, "Microsoft.VSTS.TCM.Steps", "<steps/>", 8)).toBe(9);
  const init = fetchFn.mock.calls[0][1]!;
  expect(init.redirect).toBe("error");
  expect(JSON.parse(init.body as string)).toEqual([
    { op: "test", path: "/rev", value: 8 },
    { op: "add", path: "/fields/Microsoft.VSTS.TCM.Steps", value: "<steps/>" },
  ]);
  // An unreadable response: written, but the revision is unknown.
  fetchFn.mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => ({}) }) as unknown as Response);
  expect(await writeFieldTested(deps, 62, "Microsoft.VSTS.TCM.Steps", "<steps/>", 8)).toBeNull();
  // A failed test op: the "changed" error, nothing written.
  fetchFn.mockImplementationOnce(async () => ({ ok: false, status: 409, json: async () => ({}) }) as unknown as Response);
  await expect(writeFieldTested(deps, 62, "Microsoft.VSTS.TCM.Steps", "<steps/>", 8)).rejects.toThrow(t("chat.itemChanged"));
});
