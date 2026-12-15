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
  return { sdk, fire: (name: string, id = 7) => factory?.()[name]?.({ id }) };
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
  function Probe({ id }: { id: number | null }) {
    const { revision, stale } = events.useFormSession(id);
    return <span data-testid="s">{`${revision}:${stale}`}</span>;
  }
  const view = render(<Probe id={loadedId} />);
  events.ensureRegistered();
  const value = () => screen.getByTestId("s").textContent;
  return { fire, value, rerender: (id: number) => view.rerender(<Probe id={id} />) };
}

test("switching to another work item: the panel is marked stale right away and reloads", () => {
  const { fire, value, rerender } = setup(1);
  act(() => fire("onUnloaded", 1));
  expect(value()).toBe("0:true"); // the previous work item's UI must not stay clickable
  act(() => fire("onLoaded", 2));
  expect(value()).toBe("1:true");
  rerender(2); // the reload is done for work item 2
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
