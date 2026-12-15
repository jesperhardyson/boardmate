import { createContext } from "preact";
import { useContext } from "preact/hooks";
import type { ComponentType, ReactNode } from "react";
import type { PathRef } from "@boardmate/shared";
import { t, type CardsStringKey } from "../i18n/en-cards";
import type { CardStatus } from "./chat-persistence";

// Phase D: a decided card stays in the conversation in its original look. CardStack gives each card its frame through
// this context; ProposalMessage (every card's outer frame) then locks the card (no button or input acts), dims it when it
// was discarded, replaced or expired, and shows the status line where the buttons were. Actions hides the buttons.

export type FrameStatus = CardStatus | "replaced";

export interface CardFrame {
  status: FrameStatus;
  at?: number;
  ids?: readonly number[];
  paths?: readonly PathRef[];
  /** The card is a locked copy (a restored, replaced or decided card): nothing in it can act. */
  lock: boolean;
  renderRef: (id: number, key: string) => ReactNode;
  renderPath: (kind: PathRef["kind"], path: string) => ReactNode;
}

export const CardFrameCtx = createContext<CardFrame | null>(null);
/** The provider, typed for the React JSX types the project compiles with. */
export const Framed = CardFrameCtx.Provider as unknown as ComponentType<{ value: CardFrame | null; children?: ReactNode }>;

const DIM = new Set<FrameStatus>(["discarded", "replaced", "expired"]);
export const isDim = (s: FrameStatus) => DIM.has(s);

/** "Applied · 14:02 · #3 #4": the status, when, and links to what was created or changed. */
export function StatusLine({ f }: { f: CardFrame }) {
  const d = f.at ? new Date(f.at) : null;
  return (
    <p className="card-status" role="status">
      {t(`card.${f.status}` as CardsStringKey)}
      {d && (
        <>
          {" · "}
          <time dateTime={d.toISOString()}>{d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</time>
        </>
      )}
      {f.ids?.map((id) => (
        <span key={id}> {f.renderRef(id, `s${id}`)}</span>
      ))}
      {f.paths?.map((p) => (
        <span key={p.path}> {f.renderPath(p.kind, p.path)}</span>
      ))}
    </p>
  );
}

/** True inside a locked copy: the card's own action rows aren't rendered. */
export const useLocked = (): boolean => !!useContext(CardFrameCtx)?.lock;
