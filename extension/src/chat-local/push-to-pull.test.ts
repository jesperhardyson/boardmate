// @vitest-environment node
import { expect, test } from "vitest";
import { pushToPull } from "./push-to-pull";

const collect = async <T,>(it: AsyncIterable<T>) => {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
};

test("gives the items in order, also when they're written before they're read", async () => {
  const it = pushToPull<number>(async (write) => {
    write(1);
    write(2);
    await Promise.resolve();
    write(3);
  }, new AbortController().signal);
  expect(await collect(it)).toEqual([1, 2, 3]);
});

test("ends when the run finishes with nothing written", async () => {
  expect(await collect(pushToPull<number>(async () => undefined, new AbortController().signal))).toEqual([]);
});

test("a failure comes after the items written before it", async () => {
  const seen: number[] = [];
  const run = (async () => {
    for await (const x of pushToPull<number>(async (write) => {
      write(1);
      throw new Error("broke");
    }, new AbortController().signal)) seen.push(x);
  })();
  await expect(run).rejects.toThrow("broke");
  expect(seen).toEqual([1]);
});

test("stopping ends the iteration while the run still waits, and later items are dropped", async () => {
  const stop = new AbortController();
  let write!: (n: number) => void;
  const it = pushToPull<number>(
    (w) => {
      write = w;
      w(1);
      return new Promise(() => undefined);
    },
    stop.signal,
  );
  const seen: number[] = [];
  const run = (async () => {
    for await (const x of it) {
      seen.push(x);
      stop.abort();
      write(2);
    }
  })();
  await run;
  expect(seen).toEqual([1]);
});

test("a signal already stopped gives nothing", async () => {
  const stop = new AbortController();
  stop.abort();
  expect(await collect(pushToPull<number>(async (write) => write(1), stop.signal))).toEqual([]);
});
