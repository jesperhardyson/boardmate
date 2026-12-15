import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import type { TypePair, SseChunk } from "@boardmate/shared";
import { ChildGenerator, type ChildGeneratorProps } from "./ChildGenerator";
import { t } from "../i18n/en-childgen";
import { OFF_TITLE } from "../i18n/en-project-off";
import { PROJECT_NOT_ENABLED, PROJECT_OFF_CODE } from "../api/project-off";

const SETTINGS = "https://dev.azure.com/o/p1/_settings/x.settings-hub";
const pair: TypePair = { parentType: "User Story", childType: "Task", relation: "parent-child" };
const base: ChildGeneratorProps = {
  projectId: "p1",
  parentId: 1,
  parentType: "User Story",
  typePairs: [pair],
  generate: async function* (): AsyncIterable<SseChunk> {
    yield { type: "done" };
  },
  create: async () => ({ results: [] }),
  settingsUrl: SETTINGS,
};
const generateButton = () => screen.getByRole("button", { name: new RegExp(t("childgen.generate")) }) as HTMLButtonElement;
const focusInput = () => document.getElementById("childgen-focus") as HTMLInputElement;

test("off: the heading, the notice with the settings link, and Generate and the focus box greyed out; nothing generates", () => {
  const generate = vi.fn();
  // Off: the type pairs aren't fetched so there are none.
  render(<ChildGenerator {...base} typePairs={[]} generate={generate} projectOff />);
  screen.getByText(t("childgen.title"));
  screen.getByText(OFF_TITLE);
  expect((screen.getByRole("link", { name: "Open project settings" }) as HTMLAnchorElement).href).toBe(SETTINGS);
  expect(screen.queryByText(t("childgen.noTypePairs"))).toBeNull();
  expect(generateButton().disabled).toBe(true);
  expect(generateButton().getAttribute("aria-disabled")).toBe("true");
  expect(focusInput().disabled).toBe(true);
  fireEvent.click(generateButton());
  expect(generate).not.toHaveBeenCalled();
});

test("on: no notice and Generate works", async () => {
  const generate = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "done" };
  });
  render(<ChildGenerator {...base} generate={generate} />);
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
  expect(focusInput().disabled).toBe(false);
  fireEvent.click(generateButton());
  await waitFor(() => expect(generate).toHaveBeenCalled());
});

test("a call answers not enabled on Generate: the notice instead of an error", async () => {
  async function* generate(): AsyncIterable<SseChunk> {
    yield { type: "error", code: PROJECT_OFF_CODE, message: PROJECT_NOT_ENABLED };
  }
  render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(generateButton());
  await screen.findByText(OFF_TITLE);
  expect(screen.queryByText(PROJECT_NOT_ENABLED)).toBeNull();
  expect(generateButton().disabled).toBe(true);
});

test("a call answers not enabled on Create: the notice instead of an error", async () => {
  async function* generate(): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "Do it", description: "" }] };
    yield { type: "done" };
  }
  const create = vi.fn(async () => {
    throw new Error(PROJECT_NOT_ENABLED);
  });
  render(<ChildGenerator {...base} generate={generate} create={create} />);
  fireEvent.click(generateButton());
  await screen.findByDisplayValue("Do it");
  fireEvent.click(document.querySelector(".cg-foot .btn-primary") as HTMLButtonElement);
  fireEvent.click(await screen.findByRole("button", { name: t("childgen.confirm") }));
  await screen.findByText(OFF_TITLE);
  expect(screen.queryByText(PROJECT_NOT_ENABLED)).toBeNull();
});
