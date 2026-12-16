import { test, expect, vi } from "vitest";
import { render, screen, act } from "@testing-library/preact";
import { createFormEvents, type FormEventsSdk } from "./form-events";

function fakeSdk() {
  let factory: (() => Record<string, (args: unknown) => void>) | undefined;
  const sdk: FormEventsSdk = {
    getContributionId: () => "pub.ext.work-item-form-group",
    register: vi.fn((_id: string, f: () => Record<string, (args: unknown) => void>) => {
      factory = f;
    }),
  };
  return { sdk, fire: (name: string, id: unknown = 7) => factory?.()[name]?.({ id }) };
}

test("registers one listener per iframe under the contribution's id", () => {
  const { sdk } = fakeSdk();
  const events = createFormEvents(sdk);
  events.ensureRegistered();
  events.ensureRegistered();
  expect(sdk.register).toHaveBeenCalledTimes(1);
  expect(vi.mocked(sdk.register).mock.calls[0][0]).toBe("pub.ext.work-item-form-group");
});

test("events reach subscribers with type and work item id", () => {
  const { sdk, fire } = fakeSdk();
  const events = createFormEvents(sdk);
  const seen = vi.fn();
  events.ensureRegistered();
  const off = events.subscribe(seen);
  fire("onLoaded", 3);
  fire("onUnloaded", 3);
  expect(seen.mock.calls).toEqual([[{ type: "loaded", id: 3 }], [{ type: "unloaded", id: 3 }]]);
  off();
  fire("onLoaded");
  expect(seen).toHaveBeenCalledTimes(2);
});

function setup(loadedId: number | null) {
  const { sdk, fire } = fakeSdk();
  const events = createFormEvents(sdk);
  function Probe({ id, rev }: { id: number | null; rev: number }) {
    const { revision, stale } = events.useFormSession(id, rev);
    return <span data-testid="s">{`${revision}:${stale}`}</span>;
  }
  const view = render(<Probe id={loadedId} rev={0} />);
  events.ensureRegistered();
  const value = () => screen.getByTestId("s").textContent;
  /** The panel finished reading work item `id` for revision `rev`. */
  return { fire, value, rerender: (id: number, rev: number) => view.rerender(<Probe id={id} rev={rev} />) };
}

test("switching to another work item: the panel is marked stale right away and reloads", () => {
  const { fire, value, rerender } = setup(1);
  act(() => fire("onUnloaded", 1));
  expect(value()).toBe("0:true"); // the previous work item's UI must not stay clickable
  act(() => fire("onLoaded", 2));
  expect(value()).toBe("1:true");
  rerender(2, 1); // the reload is done for work item 2
  expect(value()).toBe("1:false");
});

test("onLoaded for the work item already shown doesn't reload (no double load)", () => {
  const { fire, value } = setup(1);
  act(() => fire("onLoaded", 1));
  expect(value()).toBe("0:false");
});

test("onSaved re-reads without hiding the panel (a new work item gets its id)", () => {
  const { fire, value } = setup(1);
  act(() => fire("onSaved", 1));
  expect(value()).toBe("1:false");
});

test("A → B → A before B's read is done: A is read again (B's late read must not show for A)", () => {
  const { fire, value, rerender } = setup(1);
  act(() => fire("onUnloaded", 1));
  act(() => fire("onLoaded", 2)); // revision 1: the read for B starts
  act(() => fire("onUnloaded", 2));
  act(() => fire("onLoaded", 1)); // back to A while B's read is in flight
  expect(value()).toBe("2:true"); // a new read (B's is discarded), still hidden
  rerender(1, 2); // A's read is done
  expect(value()).toBe("2:false");
});

test("a late read for an older revision doesn't clear the stale state", () => {
  const { fire, value, rerender } = setup(1);
  act(() => fire("onUnloaded", 1));
  act(() => fire("onLoaded", 2));
  act(() => fire("onUnloaded", 2));
  act(() => fire("onLoaded", 3));
  rerender(2, 1); // B's read (revision 1) lands after C was loaded
  expect(value()).toBe("2:true");
  rerender(3, 2);
  expect(value()).toBe("2:false");
});

test("onLoaded without a numeric id: the re-read of the same work item clears the spinner", () => {
  const { fire, value, rerender } = setup(1);
  act(() => fire("onUnloaded", 1));
  act(() => fire("onLoaded", "not-a-number"));
  expect(value()).toBe("1:true");
  rerender(1, 1); // the same id as before: the read for revision 1 is done
  expect(value()).toBe("1:false");
});
