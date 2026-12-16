import { ADO_API_VERSION, ADO_API_VERSION_COMMENTS } from "@boardmate/shared/src/ado-api";
import {
  ARTIFACT_LINK_NAMES,
  artifactProject,
  checkArtifactLinkProposal,
  checkCommentProposal,
  checkTestCasesProposal,
  checkTestSuiteProposal,
  commentHtml,
  type ArtifactLinkProposal,
  type CommentProposal,
  type TestCasesProposal,
  type TestSuiteProposal,
} from "@boardmate/shared/src/reach";
import { checkWikiPageProposal, type WikiPageProposal } from "@boardmate/shared/src/insight";
import { fill, t } from "../i18n/en-reach";
import { adoErrorBody as body, capMessage as cap, conflictOrMessage, type RemoteFieldWriterDeps } from "./remote-field-writer";

// The writes behind the reach cards (comments, artifact links, test suites), with the user's token and only after
// the user approved. Each payload is checked again with the engine's rules (shared/reach.ts) before anything is
// sent. Every call sets redirect: "error" (the token never follows a redirect). Not live-verified: the status codes
// and messages ADO gives for a failed test op on relations, for TF26071 on test suites and for duplicates.

export type ReachDeps = RemoteFieldWriterDeps & {
  /** Waits before the one retry on a test plan concurrency error; injectable in tests. */
  sleep?: (ms: number) => Promise<void>;
};

const RETRY_DELAY_MS = 600;
/** An error that may have reached ADO (network error after sending): the card locks and never retries blindly. */
const uncertain = (message: string) => Object.assign(new Error(message), { uncertain: true });

/** 404/401/403/429 in words; ADO's own message (capped) for a 400 or 409; otherwise the status. */
async function writeError(res: Response, label: string): Promise<Error> {
  if (res.status === 404) return new Error(t("reach.notFound"));
  if (res.status === 401 || res.status === 403) return new Error(t("reach.forbidden"));
  if (res.status === 429) return new Error(t("chat.throttled"));
  const { message } = res.status === 400 || res.status === 409 ? await body(res) : { message: null };
  return new Error(message ? `${label}: ${cap(message)}` : t("reach.failed").replace("{status}", String(res.status)));
}

async function send(deps: ReachDeps, url: string, method: "POST" | "PATCH" | "PUT", payload: unknown, contentType = "application/json", extra: Record<string, string> = {}): Promise<Response> {
  const token = await deps.getToken();
  try {
    return await (deps.fetchFn ?? fetch)(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": contentType, ...extra },
      body: JSON.stringify(payload),
      redirect: "error",
    });
  } catch (e) {
    throw Object.assign(e instanceof Error ? e : new Error(String(e)), { sent: true });
  }
}

const projectApi = (deps: ReachDeps) => `${deps.adoBaseUrl}/${encodeURIComponent(deps.projectId)}/_apis`;

/**
 * Posts an approved comment (the comments API, 7.0-preview.3): the markdown becomes our HTML and each mention ADO's
 * mention markup, so ADO notifies the person. A network error after sending → "may have been added" (never retried).
 */
export async function postComment(p: CommentProposal, deps: ReachDeps): Promise<void> {
  const c = checkCommentProposal(p);
  if (!c) throw new Error(t("reach.invalid"));
  let res: Response;
  try {
    res = await send(deps, `${projectApi(deps)}/wit/workItems/${c.workItemId}/comments?api-version=${ADO_API_VERSION_COMMENTS}`, "POST", { text: commentHtml(c) });
  } catch (e) {
    if ((e as { sent?: unknown }).sent === true) throw uncertain(t("reach.maybeCommented"));
    throw e;
  }
  if (!res.ok) throw await writeError(res, t("reach.commentLabel"));
}

/**
 * Adds or removes an approved artifact link. The relations and the revision are read NOW; add is refused if the
 * link exists and sends `test /rev` before `add /relations/-`; remove looks the index up here (never from the
 * model) and tests `/rev` and `/relations/<i>/url` before `remove`. A Git URI must name this project (a build URI
 * carries no project; the engine built it from a build it found in this project). A network error after sending →
 * "may have been saved" (never retried).
 */
export async function applyArtifactLink(p: ArtifactLinkProposal, deps: ReachDeps): Promise<void> {
  const link = checkArtifactLinkProposal(p);
  if (!link) throw new Error(t("reach.invalid"));
  const project = artifactProject(link.kind, link.url);
  if (link.kind !== "build" && project !== deps.projectId.toLowerCase()) throw new Error(t("reach.wrongProject"));
  const itemUrl = (query: string) =>
    `${projectApi(deps)}/wit/workitems/${link.workItemId}?${query}api-version=${ADO_API_VERSION}`;
  const token = await deps.getToken();
  const read = await (deps.fetchFn ?? fetch)(itemUrl("$expand=relations&"), { headers: { Authorization: `Bearer ${token}` }, redirect: "error" });
  if (!read.ok) throw await writeError(read, t("chat.linkLabel"));
  const item = (await read.json().catch(() => null)) as { rev?: unknown; relations?: unknown } | null;
  if (typeof item?.rev !== "number") throw new Error(t("chat.linkReadFailed"));
  const relations = (Array.isArray(item.relations) ? item.relations : []) as { rel?: unknown; url?: unknown }[];
  const wanted = link.url.toLowerCase();
  const i = relations.findIndex((r) => r?.rel === "ArtifactLink" && typeof r.url === "string" && r.url.toLowerCase() === wanted);
  let ops: unknown[];
  if (link.action === "add") {
    if (i >= 0) throw new Error(t("reach.alreadyLinked"));
    ops = [
      { op: "test", path: "/rev", value: item.rev },
      { op: "add", path: "/relations/-", value: { rel: "ArtifactLink", url: link.url, attributes: { name: ARTIFACT_LINK_NAMES[link.kind] } } },
    ];
  } else {
    if (i < 0) throw new Error(t("chat.linkMissing"));
    ops = [
      { op: "test", path: "/rev", value: item.rev },
      { op: "test", path: `/relations/${i}/url`, value: relations[i].url },
      { op: "remove", path: `/relations/${i}` },
    ];
  }
  let res: Response;
  try {
    res = await send(deps, itemUrl(""), "PATCH", ops, "application/json-patch+json");
  } catch (e) {
    // The change may have reached ADO before the connection broke: the card locks instead of a blind retry.
    if ((e as { sent?: unknown }).sent === true) throw uncertain(t("chat.maybeSaved"));
    throw e;
  }
  if (res.ok) return;
  throw (await conflictOrMessage(res, t("chat.linkLabel"), "chat.linkChanged")) ?? (await writeError(res, t("chat.linkLabel")));
}

/** TF26071 ("changed by someone else") on a test plan write: a 409 or 400 whose body carries the code itself. A
 * generic 409, a 5xx or a message that only sounds like it is not: ADO may have written something then. */
async function isConcurrency(res: Response): Promise<boolean> {
  if (res.status !== 409 && res.status !== 400) return false;
  const { message, type } = await body(res.clone?.() ?? res);
  return /\bTF26071\b/.test(`${message ?? ""} ${type}`);
}

/** A test plan write, retried once after a short wait only on TF26071 (proof that nothing was written). */
async function testPlanWrite(deps: ReachDeps, url: string, payload: unknown, label: string, maybe: string): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await send(deps, url, "POST", payload);
    } catch (e) {
      if ((e as { sent?: unknown }).sent === true) throw uncertain(maybe);
      throw e;
    }
    if (res.ok) return res;
    if (await isConcurrency(res)) {
      if (attempt === 0) {
        await (deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(RETRY_DELAY_MS);
        continue;
      }
      throw new Error(t("reach.busy"));
    }
    throw await writeError(res, label);
  }
}

/** Adds the approved test cases to the suite (testplan API, one call). Adding is additive: a retry is harmless. */
export async function addTestCasesToSuite(p: TestCasesProposal, deps: ReachDeps): Promise<void> {
  const c = checkTestCasesProposal(p);
  if (!c) throw new Error(t("reach.invalid"));
  await testPlanWrite(
    deps,
    `${projectApi(deps)}/testplan/Plans/${c.planId}/Suites/${c.suiteId}/TestCase?api-version=${ADO_API_VERSION}`,
    c.items.map((i) => ({ workItem: { id: i.id } })),
    c.suiteName,
    t("reach.maybeCreated"),
  );
}

/** Creates the approved static suite; returns the new suite's id when ADO gives it. */
export async function createTestSuite(p: TestSuiteProposal, deps: ReachDeps): Promise<number | null> {
  const c = checkTestSuiteProposal(p);
  if (!c) throw new Error(t("reach.invalid"));
  const res = await testPlanWrite(
    deps,
    `${projectApi(deps)}/testplan/Plans/${c.planId}/suites?api-version=${ADO_API_VERSION}`,
    { suiteType: "staticTestSuite", name: c.name, parentSuite: { id: c.parentSuiteId } },
    c.name,
    t("reach.maybeCreated"),
  );
  const created = (await res.json().catch(() => null)) as { id?: unknown } | null;
  return typeof created?.id === "number" ? created.id : null;
}

/**
 * Writes an approved wiki page (PUT pages?path=…, 7.0). Update and append send If-Match with the ETag of the engine's
 * read, so a page someone changed since is never overwritten (412 → "the page changed", nothing written); create
 * sends none and ADO refuses an existing page (409). A network error after sending → "may have been saved".
 */
export async function writeWikiPage(p: WikiPageProposal, deps: ReachDeps): Promise<void> {
  const w = checkWikiPageProposal(p);
  if (!w) throw new Error(t("reach.invalid"));
  const version = w.version ? `&versionDescriptor.version=${encodeURIComponent(w.version)}&versionDescriptor.versionType=branch` : "";
  const url = `${projectApi(deps)}/wiki/wikis/${w.wikiId}/pages?path=${encodeURIComponent(w.path)}${version}&api-version=${ADO_API_VERSION}`;
  let res: Response;
  try {
    res = await send(deps, url, "PUT", { content: w.content }, "application/json", w.etag ? { "If-Match": w.etag } : {});
  } catch (e) {
    if ((e as { sent?: unknown }).sent === true) throw uncertain(t("reach.maybeWiki"));
    throw e;
  }
  if (res.ok) return;
  if (res.status === 412 || res.status === 409) throw new Error(t(w.mode === "create" ? "reach.wikiExists" : "reach.wikiChanged"));
  // A create under a parent page that isn't there: ADO answers 404 (not "the page no longer exists").
  if (res.status === 404 && w.mode === "create") {
    throw new Error(fill(t("reach.wikiNoParent"), { path: w.path.slice(0, w.path.lastIndexOf("/")) || "/" }));
  }
  throw await writeError(res, w.path);
}
