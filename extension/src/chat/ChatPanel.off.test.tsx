import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { ChatPanel } from "./ChatPanel";
import type { SseChunk } from "@boardmate/shared";
import { t } from "../i18n/en-chat-lazy";
import { OFF_TITLE } from "../i18n/en-project-off";
import { PROJECT_NOT_ENABLED, PROJECT_OFF_CODE } from "../api/project-off";

const SETTINGS = "https://dev.azure.com/o/p/_settings/x.settings-hub";
const box = () => screen.getByPlaceholderText(t("chat.placeholder")) as HTMLTextAreaElement;
const sendButton = () => screen.getByText(t("chat.send")).closest("button") as HTMLButtonElement;

test("off: the notice with a settings link shows, the input, Send and the starters are disabled (not hidden), nothing is sent", () => {
  const run = vi.fn();
  render(<ChatPanel run={run} onApproveProposal={vi.fn()} projectOff settingsUrl={SETTINGS} />);
  expect(screen.getByText(OFF_TITLE)).toBeTruthy();
  expect((screen.getByRole("link", { name: /project settings/i }) as HTMLAnchorElement).href).toBe(SETTINGS);
  expect(box().disabled).toBe(true);
  expect(box().getAttribute("aria-disabled")).toBe("true");
  expect(sendButton().disabled).toBe(true);
  const starters = document.querySelectorAll<HTMLButtonElement>(".starter-card");
  expect(starters.length).toBeGreaterThan(0);
  for (const s of starters) expect(s.disabled).toBe(true);
  fireEvent.keyDown(box(), { key: "Enter" });
  fireEvent.click(sendButton());
  expect(run).not.toHaveBeenCalled();
});

test("on: no notice, the input and Send work", async () => {
  const run = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "done" };
  });
  render(<ChatPanel run={run} onApproveProposal={vi.fn()} settingsUrl={SETTINGS} />);
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
  expect(box().disabled).toBe(false);
  fireEvent.input(box(), { target: { value: "hi" } });
  fireEvent.click(sendButton());
  await waitFor(() => expect(run).toHaveBeenCalled());
});

test("the engine answers not enabled: the chat switches to the notice instead of a generic error", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "error", code: PROJECT_OFF_CODE, message: PROJECT_NOT_ENABLED };
  }
  render(<ChatPanel run={run} onApproveProposal={vi.fn()} settingsUrl={SETTINGS} />);
  fireEvent.input(box(), { target: { value: "hi" } });
  fireEvent.click(sendButton());
  await screen.findByText(OFF_TITLE);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText(PROJECT_NOT_ENABLED)).toBeNull();
  expect(box().disabled).toBe(true);
  // The question isn't lost: it goes back to the (disabled) input.
  expect(box().value).toBe("hi");
});
