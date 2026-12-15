import { test, expect, vi } from "vitest";
import { render, screen } from "@testing-library/preact";
import { ChatErrorNotice } from "./ai-health";

const SETUP = "Set up your AI provider: an organization administrator connects an AI service in Organization settings → Boardmate → AI provider.";

test("ai-not-configured shows the message without Try again", async () => {
  render(<ChatErrorNotice error={{ code: "ai-not-configured", message: SETUP }} onRetry={vi.fn()} onNewConversation={vi.fn()} />);
  expect(screen.getByRole("alert").textContent).toBe(SETUP);
  expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
});

test("a regular AI error still offers Try again", () => {
  render(<ChatErrorNotice error={{ code: "ai-unavailable", message: "Down." }} onRetry={vi.fn()} onNewConversation={vi.fn()} />);
  screen.getByRole("button", { name: "Try again" });
});


