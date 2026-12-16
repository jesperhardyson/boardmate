import type { ComponentType } from "react";
import { useEffect, useState } from "preact/hooks";
import { LAZY_PANEL as T } from "../i18n/en-lazy-panel";
import { SectionSkeleton } from "../ui/SectionSkeleton";

/**
 * A panel's content as its own chunk (the project settings startup script only carries the shell). Loads the first
 * time the panel is expanded; a successful load is reused. On error: one line and "Reload page" (a new
 * import() of the same URL doesn't help, the browser caches the failure).
 */
export function lazyPanel<P>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let loaded: ComponentType<P> | undefined;
  return function LazyPanel(props: P) {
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
          console.error("Boardmate: couldn't load a settings section", e);
          if (live) setFailed(true);
        },
      );
      return () => {
        live = false;
      };
    }, []);
    if (C) return <C {...(props as P & object)} />;
    if (failed) {
      return (
        <p role="alert" className="dt-note">
          {T["panel.loadFailed"]}{" "}
          <button type="button" className="btn-link" onClick={() => window.location.reload()}>
            {T["panel.reload"]}
          </button>
        </p>
      );
    }
    return <SectionSkeleton label={T["panel.loading"]} />;
  };
}
