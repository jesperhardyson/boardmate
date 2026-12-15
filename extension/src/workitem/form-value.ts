// Small module of its own: host.ts (which the hub loads directly) only needs this function, and apply.ts pulls in
// the shared index (template formats etc.), which would then ship with the hub's initial script.

/** The form value as text. Identity fields can come as objects: the display name,
 * otherwise the unique name, otherwise empty — never "[object Object]". */
export function formValueText(value: unknown): string {
  if (value == null) return "";
  if (typeof value !== "object") return String(value);
  const { displayName, uniqueName } = value as { displayName?: unknown; uniqueName?: unknown };
  if (typeof displayName === "string" && displayName) return displayName;
  return typeof uniqueName === "string" ? uniqueName : "";
}
