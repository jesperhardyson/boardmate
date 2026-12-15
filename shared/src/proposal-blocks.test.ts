import { test, expect } from "vitest";
import { blockKey, dropExistingBlocks } from "./proposal-blocks";

const CURRENT = "Given the user has a report open\nWhen the user selects Export\nThen a PDF is downloaded\nThe report has page numbers.";

test("blockKey: casing, whitespace, list markers, markdown and punctuation do not matter", () => {
  expect(blockKey("- **Given** the  user, has a report open. ")).toBe("given the user has a report open");
  expect(blockKey("1. Then a PDF is downloaded!")).toBe(blockKey("then a pdf is downloaded"));
  expect(blockKey("### Error cases:")).toBe("error cases");
});

test("the live example: an existing Given/When/Then criterion (three bullets) is removed, the new ones remain", () => {
  const addition =
    "- Given the user has a report open \n- When the user selects Export\n- Then a PDF is downloaded\n\n" +
    "- Given the report is empty\n- When the user selects Export\n- Then the message \"Nothing to export\" is shown\n\n" +
    "- Given the export service does not respond\n- When the user selects Export\n- Then an error is shown and nothing is downloaded";
  const r = dropExistingBlocks(addition, CURRENT);
  expect(r.removed).toBe(1);
  expect(r.nothingNew).toBe(false);
  expect(r.text).toBe(
    "- Given the report is empty\n- When the user selects Export\n- Then the message \"Nothing to export\" is shown\n\n" +
      "- Given the export service does not respond\n- When the user selects Export\n- Then an error is shown and nothing is downloaded",
  );
});

test("a group with the same Given but a new When/Then is new; otherwise one line at a time is compared", () => {
  const r = dropExistingBlocks("- Given the user has a report open\n- When the network drops\n- Then an error is shown\n- The report has page numbers", CURRENT);
  expect(r.text).toBe("- Given the user has a report open\n- When the network drops\n- Then an error is shown");
  expect(r.removed).toBe(1);
});

test("a criterion on one line matches the same criterion on three lines in the field (and vice versa)", () => {
  expect(dropExistingBlocks("- Given the user has a report open, when the user selects Export, then a PDF is downloaded.", CURRENT).nothingNew).toBe(true);
  const oneLine = "Given A, when B, then C";
  expect(dropExistingBlocks("- Given A\n- When B\n- Then C", oneLine).nothingNew).toBe(true);
});

test("a new criterion made of lines from different existing criteria is new; a known introduction remains before new content", () => {
  const current = "- Given A\n- When B\n- Then C\n\n- Given D\n- When E\n- Then F";
  const mixed = "- Given A\n- When E\n- Then C";
  expect(dropExistingBlocks(mixed, current)).toEqual({ text: mixed, removed: 0, nothingNew: false });
  expect(dropExistingBlocks("Error cases:\n- New criterion", "Error cases:\n- Old one").text).toBe("Error cases:\n- New criterion");
});

test("everything already exists: nothingNew, and an introduction or heading does not count as new", () => {
  const r = dropExistingBlocks("Error cases:\n\n- The report has page numbers\n\n### More\n- Given the user has a report open\n- When the user selects Export\n- Then a PDF is downloaded", CURRENT);
  expect(r).toEqual({ text: "", removed: 2, nothingNew: true });
});

test("an introduction before a fully removed list disappears, but remains before new content", () => {
  expect(dropExistingBlocks("Existing:\n- The report has page numbers\n\nNew error cases:\n- An empty report gives a message", CURRENT).text).toBe(
    "New error cases:\n- An empty report gives a message",
  );
});

test("no existing content, or no duplicates: the text is untouched", () => {
  const addition = "- a\n\n  continuation\n- b";
  expect(dropExistingBlocks(addition, "")).toEqual({ text: addition, removed: 0, nothingNew: false });
  expect(dropExistingBlocks(addition, CURRENT)).toEqual({ text: addition, removed: 0, nothingNew: false });
});

test("indented continuation lines belong to the bullet and are removed with it", () => {
  expect(dropExistingBlocks("- The report has page numbers\n  (also on the first page)\n- New", CURRENT).text).toBe("- The report has page numbers\n  (also on the first page)\n- New");
  expect(dropExistingBlocks("- The report has page numbers\n- New", "The report has page numbers").text).toBe("- New");
});

test("empty lines and image markers: an image marker is content", () => {
  expect(dropExistingBlocks("[image 1]", CURRENT).nothingNew).toBe(false);
  expect(dropExistingBlocks("   \n\n", CURRENT).nothingNew).toBe(true);
});
