import { test, expect, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/preact";
import { useSaveAction } from "./use-save-action";

test("successful save → status saved", async () => {
  const fn = vi.fn(async () => {});
  const { result } = renderHook(() => useSaveAction(fn));
  expect(result.current.state.status).toBe("idle");
  act(() => result.current.save());
  await waitFor(() => expect(result.current.state.status).toBe("saved"));
  expect(fn).toHaveBeenCalledOnce();
});

test("failed save → status error with a message (nothing is swallowed)", async () => {
  const fn = vi.fn(async () => {
    throw new Error("ADO refused");
  });
  const { result } = renderHook(() => useSaveAction(fn));
  act(() => result.current.save());
  await waitFor(() => expect(result.current.state.status).toBe("error"));
  expect(result.current.state.error).toBe("ADO refused")
;
});
