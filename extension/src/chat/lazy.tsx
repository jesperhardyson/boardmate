import type { ComponentType, ReactNode } from "react";
import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n/en-chat";

type Card<P> = (props: P) => ReactNode;
type Loaded<P> = { C?: Card<P>; failed?: boolean };

/**
 * Lazy part of the chat (own chunk, ESM code splitting): shows `chat.loadingCard`
 * while the module loads. On a load error, `chat.cardLoadFailed` is shown with the
 * "Reload" button, which calls `reload` (default: `window.location.reload()`).
 * A new `import()` of the same URL doesn't help: the browser caches a
 * failed dynamic import in the module map, so the page must be reloaded. The chat
 * stays in sessionStorage. A successful load is reused by all instances.
 *
 * With `fallback` (inline parts like source chips) it's shown instead of both
 * the loading and the error text: the part arrives a bit later, or never, and
 * the text stays without block elements in the middle of a sentence.
 *
 * `preload()` fetches the part in advance (errors are swallowed; the instance then tries itself and shows
 * the fallback or the error text): instances mounted afterwards show directly, without an intermediate state.
 */
export function lazyCard<P>(
  load: () => Promise<{ default: Card<P> }>,
  reload: () => void = () => window.location.reload(),
  fallback?: (props: P) => ReactNode,
): ComponentType<P> & { preload: () => Promise<void> } {
  let loaded: Card<P> | undefined;

  function LazyCard(props: P) {
    const [state, setState] = useState<Loaded<P>>({ C: loaded });

    useEffect(() => {
      // Another instance (or preload) may have finished between this render and the effect.
      if (loaded) {
        if (!state.C) setState({ C: loaded });
        return;
      }
      let live = true;
      load().then(
        (m) => {
          loaded = m.default;
          if (live) setState({ C: m.default });
        },
        (e: unknown) => {
          // The original error is needed for troubleshooting (e.g. ESM chunks in Server 2022's iframe).
          console.error("Boardmate: couldn't load a lazy part", e);
          if (live) setState({ failed: true });
        },
      );
      return () => {
        live = false;
      };
    }, []);

    if (state.C) {
      const C = state.C;
      return <C {...(props as P & object)} />;
    }
    if (fallback) return fallback(props);
    if (state.failed) {
      return (
        <p role="alert" className="card-load-failed">
          {t("chat.cardLoadFailed")}{" "}
          <button type="button" onClick={reload}>
            {t("chat.reload")}
          </button>
        </p>
      );
    }
    return (
      <p role="status" className="card-loading">
        {t("chat.loadingCard")}
      </p>
    );
  }
  LazyCard.preload = () =>
    load().then(
      (m) => {
        loaded = m.default;
      },
      () => {},
    );
  return LazyCard;
}
