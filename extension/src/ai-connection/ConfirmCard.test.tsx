import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, expect, test, vi } from "vitest";
import { ConfirmCard } from "./ConfirmCard";
import type { KeyConnection } from "./connection";

afterEach(cleanup);

const connection: KeyConnection = { source: "shared", provider: "openrouter", model: "openai/gpt-4.1-mini", apiKey: "the-secret-key", baseUrl: "https://openrouter.ai/api/v1", auth: "bearer" };

test("says nothing has been sent, names what changed and that the author is unknown", () => {
  render(<ConfirmCard connection={connection} changed={["key"]} onConfirm={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.getByRole("heading", { name: "The AI setting has changed" })).toBeTruthy();
  expect(screen.getByText(/Nothing has been sent yet\./)).toBeTruthy();
  expect(screen.getByText(/can't show who changed it/)).toBeTruthy();
  const row = screen.getByText("API key").closest("tr")!;
  expect(row.textContent).toContain("Changed");
  expect(screen.getByText("Provider").closest("tr")!.textContent).toContain("Unchanged");
});

test("never shows the key", () => {
  const { container } = render(<ConfirmCard connection={connection} changed={["provider", "model", "key"]} onConfirm={vi.fn()} onCancel={vi.fn()} />);
  expect(container.innerHTML).not.toContain("the-secret-key");
});

test("a first-time confirmation doesn't claim anything changed", () => {
  render(<ConfirmCard connection={connection} changed={["provider", "model", "key"]} firstTime onConfirm={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.getByRole("heading", { name: "Confirm the AI setting" })).toBeTruthy();
  expect(screen.queryByText("Changed")).toBeNull();
});

test("nothing happens until the user chooses, and each button does its own thing", () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(<ConfirmCard connection={connection} changed={["key"]} onConfirm={onConfirm} onCancel={onCancel} />);
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Don't send" }));
  expect(onCancel).toHaveBeenCalledOnce();
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Use this setting and send" }));
  expect(onConfirm).toHaveBeenCalledOnce();
});

test("an organization's own server shows its full address", () => {
  const own: KeyConnection = { ...connection, provider: "openai-compatible", model: "qwen", baseUrl: "https://llm.contoso.local/v1" };
  render(<ConfirmCard connection={own} changed={["address"]} onConfirm={vi.fn()} onCancel={vi.fn()} />);
  const row = screen.getByText("Address").closest("tr")!;
  expect(row.textContent).toContain("https://llm.contoso.local/v1");
  expect(row.textContent).toContain("Changed");
});

test("a fixed provider shows no address row", () => {
  render(<ConfirmCard connection={connection} changed={["key"]} onConfirm={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.queryByText("Address")).toBeNull();
});

test("a fixed provider shows no address row even when the address changed (it moved off the organization's server)", () => {
  render(<ConfirmCard connection={connection} changed={["provider", "address"]} onConfirm={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.queryByText("Address")).toBeNull();
  expect(screen.getByText("Provider").closest("tr")!.textContent).toContain("Changed");
});

test("a fixed provider whose address alone changed marks the provider row as changed", () => {
  render(<ConfirmCard connection={connection} changed={["address"]} onConfirm={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.getByText("Provider").closest("tr")!.textContent).toContain("Changed");
  expect(screen.getByText("Model").closest("tr")!.textContent).toContain("Unchanged");
});

test("an organization's own server shows its address even when only the model changed", () => {
  const own: KeyConnection = { ...connection, provider: "openai-compatible", model: "qwen", baseUrl: "https://llm.contoso.local/v1" };
  render(<ConfirmCard connection={own} changed={["model"]} onConfirm={vi.fn()} onCancel={vi.fn()} />);
  const row = screen.getByText("Address").closest("tr")!;
  expect(row.textContent).toContain("https://llm.contoso.local/v1");
  expect(row.textContent).toContain("Unchanged");
});
