import { insightsScore, scoreLabel, type CheckResult, type InsightsEntry, type InsightsReport } from "@boardmate/shared/src/insights";
import type { CheckItem } from "@boardmate/shared/src/template-output";
import { fill, inPageLanguage, t } from "../i18n/en-insights-panel";
import { ReloadIcon } from "../ui/icons";
import type { ReactNode } from "react";
import "./insights.css";

/** What the panel closes with: run the field's template for the role, or a template a custom review suggested. */
export type InsightsCloseResult = { action: "template"; role: "description" | "acceptance" } | { action: "run"; templateId: string } | undefined;

export interface ReviewGroup {
  id: string;
  title: string;
  status: "running" | "done" | "error";
  items: CheckItem[];
  error?: string;
}

export interface InsightsViewProps {
  workItemId: number;
  status: "analyzing" | "ready" | "error";
  error?: string;
  report: InsightsReport | null;
  /** The rule checks while the report is missing (preliminary score). */
  preliminary: CheckResult[] | null;
  reviews: ReviewGroup[];
  /** The field panel's templates that a review may suggest (id → title). */
  runnable: ReadonlyMap<string, string>;
  workItemUrl: (id: number) => string | undefined;
  onAnalyze: () => void;
  /** Write suggestion and suggested templates: the panel closes with the result. */
  onClose: (result: InsightsCloseResult) => void;
  /** "Ask the assistant" on an open question: switches to Chat and sends the text. */
  onAsk: (text: string) => void;
  /** "Help me" on an issue: switches to Chat and asks for help with the check. */
  onHelp: (result: CheckResult) => void;
  /** The chat has changed the work item since the analysis: show that it needs to run again. */
  stale?: boolean;
  /** When the shown report was made (ISO); a saved report can be days old, so it says so. */
  analyzedAt?: string;
  /** Write suggestion runs the field panel's template: false when the sidebar was opened from a menu (no field panel). */
  canWrite?: boolean;
}

const LIST = new Set(["questions", "decisions"]);
const MARK: Record<CheckItem["mark"], string> = { ok: "✓", missing: "✗", unclear: "?" };
const SEGMENTS = 10;
/** Skeleton rows for the AI checks (width in percent) while the analysis runs. */
const SKELETON_CHECKS = [78, 64, 86];

/** The spec health tone: same thresholds as scoreLabel (ready, needs review, needs work). */
const tone = (score: number) => (score >= 80 ? "is-good" : score >= 50 ? "is-warn" : "is-bad");

/** A shimmering placeholder; always under an aria-hidden parent. */
const Skel = ({ w, h = 12 }: { w: string; h?: number }) => <span className="ins-skel" style={{ width: w, height: `${h}px` }} />;

function Section(p: { id: string; heading: string; count?: number; children: ReactNode }) {
  return (
    <section className="ins-section" aria-labelledby={p.id}>
      <div className="ins-section-head">
        <h3 id={p.id} className="ins-label">
          {p.heading}
        </h3>
        {p.count !== undefined && <span className="ins-muted">{p.count}</span>}
      </div>
      {p.children}
    </section>
  );
}

function Entry({ entry, href, action }: { entry: InsightsEntry; href: string | undefined; action?: ReactNode }) {
  return (
    <div className="ins-entry">
      <div className="ins-entry-text">
        <span>{entry.text}</span>{" "}
        <span className="ins-muted">
          —{" "}
          {href ? (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {entry.source.label}
            </a>
          ) : (
            entry.source.label
          )}
        </span>
      </div>
      {action}
    </div>
  );
}

/** The Insights tab in the side panel: spec health, decisions, open questions and custom checks. */
export function InsightsView(p: InsightsViewProps) {
  const results = p.report?.results ?? p.preliminary ?? [];
  const busy = p.status === "analyzing" && !p.report;
  const score = p.report ? p.report.score : busy ? null : insightsScore(results);
  const checks = results.filter((r) => r.status !== "unknown" && !LIST.has(r.check)).map(inPageLanguage);
  // A comment is on the work item: the link goes to the work item. A linked work item has its own link.
  const link = (e: InsightsEntry) => p.workItemUrl(e.source.kind === "item" ? e.source.id : p.workItemId);
  const filled = score === null ? 0 : Math.round(score / SEGMENTS);

  return (
    <div className="ins" aria-busy={busy ? "true" : "false"}>
      <div className="ins-top">
        {p.status === "analyzing" ? (
          <span className="ins-muted" role="status">
            {t("insights.analyzing")}
          </span>
        ) : (
          <>
            {p.analyzedAt && !Number.isNaN(Date.parse(p.analyzedAt)) && (
              <span className="ins-muted ins-analyzed">
                {fill(t("insights.analyzedAt"), {
                  when: new Date(p.analyzedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
                })}
              </span>
            )}
            <button type="button" className="ins-link-btn" onClick={p.onAnalyze}>
              <ReloadIcon />
              {t("insights.again")}
            </button>
          </>
        )}
      </div>

      {p.stale && p.status !== "analyzing" && (
        <div className="ins-stale" role="status">
          <span>{t("insights.stale")}</span>
          <button type="button" className="ins-link-btn" onClick={p.onAnalyze}>
            <ReloadIcon />
            {t("insights.again")}
          </button>
        </div>
      )}

      {p.status === "error" && p.error && (
        <p className="ins-error" role="alert">
          {p.error}
        </p>
      )}

      <section className="ins-card" aria-labelledby="ins-health">
        <div className="ins-section-head">
          <h3 id="ins-health" className="ins-label">
            {t("insights.health")}
          </h3>
          {score !== null ? (
            <span className="ins-score">
              <strong>{score}</strong> <span className="ins-muted">{t("insights.outOf")}</span>
            </span>
          ) : (
            <span aria-hidden="true">
              <Skel w="56px" h={18} />
            </span>
          )}
        </div>
        {score !== null ? (
          <>
            <div className={`ins-segs ${tone(score)}`} aria-hidden="true">
              {Array.from({ length: SEGMENTS }, (_, i) => (
                <span key={i} className={`ins-seg${i < filled ? " is-on" : ""}`} />
              ))}
            </div>
            <span className="ins-muted ins-score-label">
              {scoreLabel(score)}
              {!p.report && ` · ${t("insights.preliminary")}`}
            </span>
          </>
        ) : (
          <div aria-hidden="true">
            <Skel w="100%" h={6} />
          </div>
        )}
        <div className="ins-checks">
          {checks.map((r) => (
            <div key={r.check} className={`ins-check is-${r.status}`}>
              <span className="ins-mark" aria-hidden="true">
                {r.status === "ok" ? "✓" : "○"}
              </span>
              <span className="sr-only">{t(r.status === "ok" ? "insights.mark.ok" : "insights.mark.gap")}</span>
              <span className="ins-row-text">
                <span>{r.title}</span>
                {r.status === "gap" && r.detail && <span className="ins-muted">{r.detail}</span>}
              </span>
              {r.status === "gap" && (
                <span className="ins-actions">
                  {/* Write suggestion only when the type has the field (the server then sets role, #98). */}
                  {r.role && p.canWrite !== false && (
                    <button type="button" className="ins-ghost" onClick={() => p.onClose({ action: "template", role: r.role! })}>
                      {t("insights.write")}
                    </button>
                  )}
                  <button type="button" className="ins-ghost" aria-label={fill(t("insights.helpLabel"), { title: r.title })} onClick={() => p.onHelp(r)}>
                    {t("insights.help")}
                  </button>
                </span>
              )}
            </div>
          ))}
          {busy && (
            <div className="ins-skel-rows" aria-hidden="true">
              {SKELETON_CHECKS.map((w) => (
                <div key={w} className="ins-check">
                  <Skel w="14px" h={14} />
                  <Skel w={`${w}%`} />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {busy ? (
        <>
          <Section id="ins-decisions" heading={t("insights.decisions")}>
            <div className="ins-skel-rows" aria-hidden="true">
              <Skel w="80%" />
            </div>
          </Section>
          <Section id="ins-questions" heading={t("insights.questions")}>
            <div className="ins-skel-rows" aria-hidden="true">
              <Skel w="72%" />
              <Skel w="58%" />
            </div>
          </Section>
        </>
      ) : (
        <>
          {p.report && p.report.decisions.length > 0 && (
            <Section id="ins-decisions" heading={t("insights.decisions")} count={p.report.decisions.length}>
              {p.report.decisions.map((e, i) => (
                <Entry key={i} entry={e} href={link(e)} />
              ))}
            </Section>
          )}
          {p.report && p.report.questions.length > 0 && (
            <Section id="ins-questions" heading={t("insights.questions")} count={p.report.questions.length}>
              {p.report.questions.map((e, i) => (
                <Entry
                  key={i}
                  entry={e}
                  href={link(e)}
                  action={
                    <button type="button" className="ins-link-btn" onClick={() => p.onAsk(fill(t("insights.askQuestion"), { id: p.workItemId, text: e.text }))}>
                      {t("insights.ask")}
                    </button>
                  }
                />
              ))}
            </Section>
          )}
        </>
      )}

      {p.reviews.length > 0 && (
        <Section id="ins-own" heading={t("insights.own")}>
          {p.reviews.map((g) => (
            <div key={g.id} className="ins-group">
              <h4>{g.title}</h4>
              {g.status === "running" && <p className="ins-muted">{t("insights.reviewing")}</p>}
              {g.status === "error" && <p className="ins-error">{fill(t("insights.reviewFailed"), { error: g.error ?? "" })}</p>}
              {g.items.map((item, i) => (
                <div key={i} className={`ins-check is-${item.mark}`}>
                  <span className="ins-mark" aria-hidden="true">
                    {MARK[item.mark]}
                  </span>
                  <span className="sr-only">{t(`insights.mark.${item.mark}`)}</span>
                  <span className="ins-row-text">{item.text}</span>
                  {item.run && p.runnable.has(item.run) && (
                    <button type="button" className="ins-ghost" onClick={() => p.onClose({ action: "run", templateId: item.run! })}>
                      {p.runnable.get(item.run)}
                    </button>
                  )}
                </div>
              ))}
            </div>
          ))}
        </Section>
      )}

      <p className="ins-muted ins-note">{busy ? t("insights.skeletonNote") : t("insights.aiNote")}</p>
    </div>
  );
}
