/** Turns a run that writes items into items to read. Stopping ends the reading at once, even if the run still waits. */
export async function* pushToPull<T>(run: (write: (item: T) => void) => Promise<void>, signal: AbortSignal): AsyncIterable<T> {
  if (signal.aborted) return;
  const queue: T[] = [];
  let wake: (() => void) | null = null;
  const notify = () => {
    wake?.();
    wake = null;
  };
  let finished = false;
  let failed: { error: unknown } | null = null;

  signal.addEventListener("abort", notify, { once: true });
  run((item) => {
    if (signal.aborted) return;
    queue.push(item);
    notify();
  }).then(
    () => {
      finished = true;
      notify();
    },
    (error: unknown) => {
      failed = { error };
      finished = true;
      notify();
    },
  );

  try {
    for (;;) {
      while (queue.length > 0) {
        if (signal.aborted) return;
        yield queue.shift()!;
      }
      if (signal.aborted) return;
      if (finished) {
        if (failed) throw (failed as { error: unknown }).error;
        return;
      }
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
  } finally {
    signal.removeEventListener("abort", notify);
  }
}
