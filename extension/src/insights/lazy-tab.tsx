import type { ComponentType } from "react";
import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n/en-insights-panel";

/**
 * A sidebar tab that loads lazily (its own chunk): the chat (without the chat's lazyCard and its strings in the panel's
 * startup script) and Break down. The component renders as an element (own hooks). A load error is shown; the browser
 * caches a failed import(), so only a new panel helps. `lines` picks the loading and failure lines: the chat's, or a
 * plain tab's. They're read when the tab renders: tabs are made when the startup script loads, before the language is set.
 */
export function lazyTab<P extends object>(
  load: () => Promise<ComponentType<P>>,
  lines: "chat" | "tab" = "chat",
): ComponentType<P> {
  let loaded: ComponentType<P> | undefined;
  return function LazyTab(props: P) {
    const [C, setC] = useState<ComponentType<P> | undefined>(() => loaded);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (loaded) return;
      let live = true;
      load().then(
        (c) => {
          loaded = c;
          if (live) setC(() => c);
        },
        (e: unknown) => {
          console.error("Boardmate: couldn't load the tab", e);
          if (live) setFailed(true);
        },
      );
      return () => {
        live = false;
      };
    }, []);
    if (C) return <C {...props} />;
    const chat = lines === "chat";
    if (failed) return <p role="alert" className="ins-error">{t(chat ? "insights.chatFailed" : "sidebar.tabFailed")}</p>;
    return (
      <p role="status" className="ins-muted insp-loading">
        {t(chat ? "insights.chatLoading" : "sidebar.tabLoading")}
      </p>
    );
  };
}
