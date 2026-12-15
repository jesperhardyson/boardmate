/** Longest first name we address people by (anything longer is probably not a name). */
const MAX_FIRST_NAME = 40;

/**
 * The first name from an ADO display name: "First Last" or, as often in
 * AD, "Last, First". User names (DOMAIN\user, email) and anything else that
 * does not look like a name give undefined; then the user is not addressed by name.
 */
export function firstName(displayName: unknown): string | undefined {
  if (typeof displayName !== "string") return undefined;
  const raw = displayName.includes(",") ? displayName.slice(displayName.indexOf(",") + 1) : displayName;
  const first = raw.trim().split(/\s+/)[0] ?? "";
  if (first.length === 0 || first.length > MAX_FIRST_NAME) return undefined;
  return /^[\p{L}][\p{L}'-]*$/u.test(first) ? first : undefined;
}
