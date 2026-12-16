import type { TypePair } from "@boardmate/shared";
import { fill, t } from "../i18n/en-settings";
import { STANDARD_TEMPLATE_IDS } from "../prompts/standard-template-ids";
import { pairKey, type SettingsState } from "./drafts";
import type { PillTone } from "./PanelCard";

// The panel headers' summary and status badge, computed from the draft (they follow what the user changes).
// The badge is a status from one vocabulary (On / Off / Needs attention, S2); the details go in the summary line.

export type PanelId = "insights" | "generator" | "sources" | "templates" | "fields";

export interface PanelSummary {
  text: string;
  pill: string;
  tone: PillTone;
}

export interface SummaryContext {
  discovered: readonly TypePair[];
  ownTemplates: number;
  orgTemplateIds: readonly string[];
  /** The project's types (the field roles table); undefined = not loaded yet, null = couldn't be read. */
  types: readonly string[] | null | undefined;
}

const MAX_LISTED = 3;

function typeList(types: readonly string[]): string {
  const shown = types.slice(0, MAX_LISTED).join(", ");
  return types.length > MAX_LISTED ? fill(t("sum.moreTypes"), { list: shown, n: types.length - MAX_LISTED }) : shown;
}

function repoCount(repos: "all" | readonly string[]): string {
  if (repos === "all") return t("sum.reposAll");
  if (repos.length === 0) return t("sum.reposNone");
  return repos.length === 1 ? t("sum.reposOne") : fill(t("sum.repos"), { n: repos.length });
}

export function panelSummaries(d: SettingsState, ctx: SummaryContext): Record<PanelId, PanelSummary> {
  const onOff = (on: boolean): Pick<PanelSummary, "pill" | "tone"> => (on ? { pill: t("pill.on"), tone: "ok" } : { pill: t("pill.off"), tone: "neutral" });
  // A section that couldn't be read: we don't know its status.
  const unknown: PanelSummary = { text: t("sum.loadFailed"), pill: t("pill.unknown"), tone: "neutral" };

  const insights: PanelSummary = !d.insights
    ? unknown
    : d.insights.enabled
      ? {
          text: fill(t("sum.insights"), { n: d.insights.checks.length, types: d.insights.types ? typeList(d.insights.types) : t("sum.allTypes") }),
          ...onOff(true),
        }
      : { text: t("sum.insightsOff"), ...onOff(false) };

  const known = new Set(ctx.discovered.map(pairKey));
  const enabledPairs = d.generator ? d.generator.pairs.filter((p) => known.has(pairKey(p))).length : 0;
  const generator: PanelSummary = !d.generator
    ? unknown
    : ctx.discovered.length === 0
      ? { text: t("sum.generatorNone"), ...onOff(false) }
      : { text: fill(t("sum.generator"), { n: enabledPairs, total: ctx.discovered.length }), ...onOff(enabledPairs > 0) };

  // The three sources: the wiki, the repos' Markdown and code; code that couldn't be read counts as off. The
  // Azure DevOps help (adoDocs) is no longer a source and is not counted.
  const docs = (["wiki", "repoDocs"] as const).filter((k) => d.caps[k]).length;
  const code = d.code?.enabled ? d.code : null;
  const sources: PanelSummary = {
    text: fill(t("sum.sources"), {
      n: docs + (code ? 1 : 0),
      total: 3,
      code: code ? fill(t("sum.codeOn"), { repos: repoCount(code.repos) }) : t("sum.codeOff"),
    }),
    ...onOff(docs > 0 || !!code),
  };

  const hidden = new Set(d.hidden);
  const hiddenCount = [...STANDARD_TEMPLATE_IDS, ...ctx.orgTemplateIds].filter((id) => hidden.has(id)).length;
  const counts = { std: STANDARD_TEMPLATE_IDS.length, org: ctx.orgTemplateIds.length, own: ctx.ownTemplates, hidden: hiddenCount };
  const templates: PanelSummary = {
    // No organization templates: the organization isn't mentioned.
    text: fill(t(counts.org ? (hiddenCount === 1 ? "sum.templatesOne" : "sum.templates") : hiddenCount === 1 ? "sum.templatesNoOrgOne" : "sum.templatesNoOrg"), counts),
    ...onOff(counts.std + counts.org + counts.own - hiddenCount > 0),
  };

  const own = d.roles ? Object.values(d.roles).reduce((n, e) => n + Object.keys(e).length, 0) : 0;
  // Fields and roles has no on/off: the badge says whether the suggestions are used as they are.
  const fields: PanelSummary = !d.roles
    ? unknown
    : {
        text: ctx.types ? fill(t("sum.fields"), { types: ctx.types.length, own }) : fill(t("sum.fieldsNoTypes"), { own }),
        pill: own > 0 ? t("pill.custom") : t("pill.suggested"),
        tone: "neutral",
      };

  return { insights, generator, sources, templates, fields };
}
