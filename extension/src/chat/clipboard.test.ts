import { test, expect, vi, afterEach } from "vitest";
import { copyText } from "./clipboard";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

test("the text area fallback copies and gives focus back to the element that had it (the Copy button)", () => {
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  const exec = vi.fn(() => true);
  Object.defineProperty(document, "execCommand", { value: exec, configurable: true });
  const button = document.createElement("button");
  document.body.appendChild(button);
  button.focus();
  const done = vi.fn();
  copyText("hello", done);
  expect(exec).toHaveBeenCalledWith("copy");
  expect(done).toHaveBeenCalledWith(true);
  expect(document.querySelector("[data-copy-buffer]")).toBeNull();
  expect(document.activeElement).toBe(button);
});
