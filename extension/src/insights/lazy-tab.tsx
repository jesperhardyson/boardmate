import type { ComponentType } from "react";
import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n/en-insights-panel";

/**
 * A sidebar tab that loads lazily (its own chunk): the chat (without the chat's lazyCard and its strings in the panel's
 * startup script) and Break down. The component renders as an element (own hooks). A load error is shown; the browser
 * caches a failed import(), so only a new panel helps. `text` is the loading and failure lines (default: the chat's).
 */
export function lazyTab<P extends object>(
  load: () => Promise<ComponentType<P>>,
  text: { loading: string; failed: string } = { loading: t("insights.chatLoading"), failed: t("insights.chatFailed") },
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
    if (failed) return <p role="alert" className="ins-error">{text.failed}</p>;
    return (
      <p role="status" className="ins-muted insp-loading">
        {text.loading}
      </p>
    );
  };
}
