// Where the chat engine's caught errors go. The browser sets no sink, so nothing about a user's content or key can end up
// in a browser log. A test can set one.

type ErrorSink = (where: string, error: unknown) => void;

let sink: ErrorSink | null = null;

export function setErrorSink(next: ErrorSink): void {
  sink = next;
}

export function logError(where: string, error: unknown): void {
  try {
    sink?.(where, error);
  } catch {
    // Logging must never change what the caller does.
  }
}
