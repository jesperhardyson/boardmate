import { test, expect } from "vitest";
import {
  LINK_RELS,
  MAX_MOVE_ITEMS,
  checkLinkProposal,
  checkMoveProposal,
  relationTargetId,
} from "./batch-proposals";

test("the link types map to ADO's relation names", () => {
  expect(LINK_RELS).toEqual({
    child: "System.LinkTypes.Hierarchy-Forward",
    parent: "System.LinkTypes.Hierarchy-Reverse",
    related: "System.LinkTypes.Related",
  });
  expect(MAX_MOVE_ITEMS).toBe(25);
});

test("relationTargetId: the last segment of the relation's URL, otherwise null", () => {
  expect(relationTargetId("http://ado/org/_apis/wit/workItems/42")).toBe(42);
  expect(relationTargetId("http://ado/org/_apis/wit/workItems/42/")).toBeNull();
  expect(relationTargetId("http://ado/org/_apis/git/repos/x")).toBeNull();
  expect(relationTargetId(7)).toBeNull();
});

test("checkLinkProposal: a valid link is accepted, unknown type/action and self-link are rejected", () => {
  expect(checkLinkProposal({ sourceId: 7, targetId: 2, type: "parent", action: "add" })).toEqual({
    sourceId: 7,
    targetId: 2,
    type: "parent",
    action: "add",
  });
  expect(checkLinkProposal({ sourceId: 7, targetId: 2, type: "related", action: "remove" })).not.toBeNull();
  for (const bad of [
    { sourceId: 7, targetId: 7, type: "child", action: "add" },
    { sourceId: 7, targetId: 2, type: "duplicate", action: "add" },
    { sourceId: 7, targetId: 2, type: "child", action: "toggle" },
    { sourceId: 0, targetId: 2, type: "child", action: "add" },
    { sourceId: 1.5, targetId: 2, type: "child", action: "add" },
    { sourceId: 7, targetId: "2", type: "child", action: "add" },
    { sourceId: 7, targetId: 2, type: "toString", action: "add" },
    null,
    "x",
  ]) {
    expect(checkLinkProposal(bad), JSON.stringify(bad)).toBeNull();
  }
});

const item = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  title: `T${id}`,
  type: "Task",
  current: "P\\Sprint 1",
  ...over,
});

test("checkMoveProposal: a valid move suggestion is accepted and normalized", () => {
  expect(
    checkMoveProposal({ field: "System.IterationPath", value: " P\\Sprint 2 ", items: [item(1), item(2)] }),
  ).toEqual({ field: "System.IterationPath", value: "P\\Sprint 2", items: [item(1), item(2)] });
});

test("checkMoveProposal: wrong field, invalid path, no work items or more than 25 are rejected", () => {
  expect(checkMoveProposal({ field: "System.State", value: "Active", items: [item(1)] })).toBeNull();
  expect(checkMoveProposal({ field: "System.AreaPath", value: "", items: [item(1)] })).toBeNull();
  expect(checkMoveProposal({ field: "System.AreaPath", value: "P", items: [] })).toBeNull();
  expect(checkMoveProposal({ field: "System.AreaPath", value: "P", items: "x" })).toBeNull();
  const many = Array.from({ length: 26 }, (_, i) => item(i + 1));
  expect(checkMoveProposal({ field: "System.AreaPath", value: "P", items: many })).toBeNull();
  expect(checkMoveProposal({ field: "System.AreaPath", value: "P", items: many.slice(0, 25) })?.items).toHaveLength(25);
});

test("checkMoveProposal: invalid rows and duplicates are dropped, text is never turned into HTML", () => {
  const p = checkMoveProposal({
    field: "System.AreaPath",
    value: "P\\Web",
    items: [item(1), item(1), item(0), { id: 3, title: 5 }, item(4, { title: "<b>x</b>" }), item(5, { current: "x".repeat(401) })],
  });
  expect(p?.items.map((i) => i.id)).toEqual([1, 4]);
  expect(p?.items[1].title).toBe("<b>x</b>");
  expect(checkMoveProposal({ field: "System.AreaPath", value: "P", items: [item(0)] })).toBeNull();
});

test("exported from the package index", async () => {
  const index = await import("./index");
  expect(index.checkMoveProposal).toBe(checkMoveProposal);
  expect(index.checkLinkProposal).toBe(checkLinkProposal);
});
