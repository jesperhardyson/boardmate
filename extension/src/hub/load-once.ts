/**
 * A lazy module loaded once. A failed `import()` is cached by the browser
 * (the page must be reloaded), so the error becomes `failure` — the user's text — instead
 * of the browser's message.
 */
export function loadOnce<T>(load: () => Promise<T>, failure: string): () => Promise<T> {
  let loaded: Promise<T> | undefined;
  return () =>
    (loaded ??= load().catch((e: unknown) => {
      console.error("Boardmate: couldn't load a lazy part", e);
      throw new Error(failure);
    }));
}
