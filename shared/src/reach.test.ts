import { test, expect } from "vitest";
import {
  artifactProject,
  artifactUri,
  checkArtifactLinkProposal,
  checkCommentProposal,
  checkTestCasesProposal,
  checkTestSuiteProposal,
  commentHtml,
  MAX_COMMENT_LENGTH,
  MAX_SUITE_CASES,
  suiteNameError,
} from "./reach";
import { sanitizeHtml } from "./sanitize-html";

const P = "11111111-2222-3333-4444-555555555555";
const R = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const U = "99999999-8888-7777-6666-555555555555";

test("artifactUri builds ADO's vstfs URIs", () => {
  expect(artifactUri("pull-request", P, R, 12)).toBe(`vstfs:///Git/PullRequestId/${P}%2F${R}%2F12`);
  expect(artifactUri("commit", P, R, "ABCDEF0123456789abcdef0123456789abcdef01")).toBe(
    `vstfs:///Git/Commit/${P}%2F${R}%2Fabcdef0123456789abcdef0123456789abcdef01`,
  );
  expect(artifactUri("branch", P, R, "feature/login fix")).toBe(`vstfs:///Git/Ref/${P}%2F${R}%2FGBfeature%2Flogin%20fix`);
  expect(artifactUri("build", P, R, 77)).toBe("vstfs:///Build/Build/77");
});

test("checkArtifactLinkProposal: only the kind's exact URI shape is accepted", () => {
  const ok = { workItemId: 5, kind: "pull-request", url: artifactUri("pull-request", P, R, 3), label: "PR 3", action: "add" };
  expect(checkArtifactLinkProposal(ok)).toEqual(ok);
  expect(artifactProject("pull-request", ok.url)).toBe(P);
  expect(checkArtifactLinkProposal({ ...ok, kind: "build" })).toBeNull();
  expect(checkArtifactLinkProposal({ ...ok, url: "https://evil.example/x" })).toBeNull();
  expect(checkArtifactLinkProposal({ ...ok, url: `${ok.url}%2F1` })).toBeNull();
  expect(checkArtifactLinkProposal({ ...ok, action: "replace" })).toBeNull();
  expect(checkArtifactLinkProposal({ ...ok, label: "" })).toBeNull();
  expect(checkArtifactLinkProposal({ ...ok, workItemId: 0 })).toBeNull();
  const branch = { ...ok, kind: "branch", url: artifactUri("branch", P, R, "main") };
  expect(checkArtifactLinkProposal(branch)).not.toBeNull();
  expect(checkArtifactLinkProposal({ ...branch, url: `${branch.url}"><x` })).toBeNull();
  expect(checkArtifactLinkProposal({ ...ok, kind: "build", url: "vstfs:///Build/Build/9" })).not.toBeNull();
  expect(artifactProject("build", "vstfs:///Build/Build/9")).toBeNull();
});

test("checkCommentProposal: mentions must be GUIDs and every token must point to one", () => {
  const ok = { workItemId: 3, text: "@[0] please check", mentions: [{ id: U, displayName: "Anna  Smith" }] };
  expect(checkCommentProposal(ok)).toEqual({ ...ok, mentions: [{ id: U, displayName: "Anna Smith" }] });
  expect(checkCommentProposal({ ...ok, text: "@[1] hi" })).toBeNull();
  expect(checkCommentProposal({ ...ok, mentions: [{ id: "x", displayName: "A" }] })).toBeNull();
  expect(checkCommentProposal({ ...ok, text: "" })).toBeNull();
  expect(checkCommentProposal({ ...ok, text: "x".repeat(MAX_COMMENT_LENGTH + 1) })).toBeNull();
  expect(checkCommentProposal({ ...ok, mentions: Array.from({ length: 6 }, () => ({ id: U, displayName: "A" })) })).toBeNull();
});

test("commentHtml: markdown becomes our HTML and the mention ADO's markup; text is escaped", () => {
  const html = commentHtml({
    workItemId: 3,
    text: "@[0] can you **check** <b>this</b>?\n\n- one\n- two",
    mentions: [{ id: U.toUpperCase(), displayName: "Anna <Smith>" }],
  });
  expect(html).toBe(
    `<p><a href="#" data-vss-mention="version:2.0,${U}">@Anna &lt;Smith&gt;</a> can you <strong>check</strong> &lt;b&gt;this&lt;/b&gt;?</p>` +
      "<ul><li>one</li><li>two</li></ul>",
  );
  // Apart from the mention anchor, the output is a fixed point of the allow-list (nothing else is injected).
  const withoutMention = commentHtml({ workItemId: 3, text: "plain <script>x</script>", mentions: [] });
  expect(sanitizeHtml(withoutMention)).toBe(withoutMention);
});

test("checkTestCasesProposal: 1–50 unique rows", () => {
  const ok = { planId: 1, planName: "Release", suiteId: 2, suiteName: "Sprint 14", items: [{ id: 7, title: "Login" }] };
  expect(checkTestCasesProposal(ok)).toEqual(ok);
  expect(checkTestCasesProposal({ ...ok, items: [] })).toBeNull();
  expect(checkTestCasesProposal({ ...ok, items: [{ id: 7, title: "a" }, { id: 7, title: "b" }] })).toBeNull();
  const many = Array.from({ length: MAX_SUITE_CASES + 1 }, (_, i) => ({ id: i + 1, title: "t" }));
  expect(checkTestCasesProposal({ ...ok, items: many })).toBeNull();
});

test("checkTestSuiteProposal and suiteNameError", () => {
  const ok = { planId: 1, planName: "Release", parentSuiteId: 2, parentName: "Release", name: " Sprint 15 " };
  expect(checkTestSuiteProposal(ok)).toEqual({ ...ok, name: "Sprint 15" });
  expect(checkTestSuiteProposal({ ...ok, name: "a/b" })).toBeNull();
  expect(suiteNameError("")).toMatch(/name/);
  expect(suiteNameError("x".repeat(257))).toMatch(/256/);
  expect(suiteNameError("ok")).toBeNull();
});
