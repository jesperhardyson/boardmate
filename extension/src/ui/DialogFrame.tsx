import type { ReactNode } from "react";
import { useRef } from "preact/hooks";
import { useDialogSize } from "./use-dialog-size";

/**
 * The frame around a host dialog's content (layout.openCustomDialog): the scroll container fills the iframe and the
 * inner element has the content's natural height, which is measured and requested as the dialog's size.

 */
export function DialogFrame({ children, panel }: { children: ReactNode; /** In a side panel: the host sizes it, nothing is requested. */ panel?: boolean }) {
  const content = useRef<HTMLDivElement>(null);
  useDialogSize(content, !panel);
  return (
    <div className="dialog-scroll">
      <div ref={content}>{children}</div>
    </div>
  );
}
