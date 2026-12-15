import { useEffect, useState } from "preact/hooks";
import type { TypePair } from "@boardmate/shared";
import { loadChildTypePairs } from "../api/child-type-pairs";
import { lazyPanel } from "../settings/lazy-panel";
import type { LocalBreakdownGateProps } from "../breakdown-local/host";
import { isProjectOffError } from "../api/project-off";
import { getProjectSettingsUrl, workItemUrl } from "../host";
import { ChildGenerator } from "../childgen/ChildGenerator";
import { offChildgenCalls } from "../childgen/connect";
import type { ChildGeneratorProps } from "../childgen/ChildGenerator";
import { t } from "../i18n/en-insights-panel";
import type { SidebarBreakdownProps } from "./Sidebar";

// The sidebar's Break down tab (lazy chunk, loaded when the tab opens): the child generator from the form's
// "Break down work item" page, for the sidebar's work item.

/** The generator waits for this user's AI connection (a lazy chunk). */
const LocalBreakdownGate = lazyPanel<LocalBreakdownGateProps>(() => import("../breakdown-local/host").then((m) => m.LocalBreakdownGate));

export interface BreakdownConfig {
  projectId: string;
  parentId: number;
  parentType: string;
  orgUrl: string | undefined;
  /** Boardmate is off for the project: the generator's notice; the type pairs aren't fetched. */
  off?: boolean;
}

type Pairs = { typePairs: TypePair[]; typeCategories?: Record<string, string>; off?: boolean };

export function ConnectedBreakdown({ cfg, onCreated }: { cfg: BreakdownConfig } & SidebarBreakdownProps) {
  const [pairs, setPairs] = useState<Pairs | null>(cfg.off ? { typePairs: [], off: true } : null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (cfg.off) return;
    loadChildTypePairs(cfg.projectId).then(
      ({ enabled, typeCategories }) => setPairs({ typePairs: enabled, typeCategories }),
      // The read says off: the generator's notice instead of an error.
      (e: unknown) => (isProjectOffError(e) ? setPairs({ typePairs: [], off: true }) : setError(e instanceof Error ? e.message : String(e))),
    );
  }, []);
  if (error) return <p role="alert" className="ins-error">{error}</p>;
  if (!pairs) return <p role="status" className="ins-muted insp-loading">{t("sidebar.tabLoading")}</p>;
  const { orgUrl, projectId, parentId, parentType } = cfg;
  const generator = (calls: Pick<ChildGeneratorProps, "generate" | "create">) => (
    <ChildGenerator
      embedded
      workItemUrl={orgUrl ? (id) => workItemUrl(orgUrl, projectId, id) : undefined}
      projectId={projectId}
      parentId={parentId}
      parentType={parentType}
      typePairs={pairs.typePairs}
      typeCategories={pairs.typeCategories}
      projectOff={pairs.off}
      settingsUrl={getProjectSettingsUrl(orgUrl) || undefined}
      onCreated={onCreated}
      {...calls}
    />
  );
  if (!pairs.off) {
    return (
      <LocalBreakdownGate projectId={projectId} parentId={parentId} parentType={parentType}>
        {generator}
      </LocalBreakdownGate>
    );
  }
  return generator(offChildgenCalls);
}
