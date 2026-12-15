// Turns ADO's error response on create into one short line for the client.
// ADO's text is untrusted: only `message` from a JSON response is used, markup is
// stripped and the length is capped. Raw HTML (e.g. a proxy's error page) is never forwarded.

const MAX_MESSAGE = 300;
const MAX_FIELD_NAME = 100;

// "TF401320: Rule Error for field Risk Level. Error code: Required, InvalidEmpty."
const RULE_ERROR = /Rule Error for field (.+?)\. Error code: ([^.]*)/i;

/** Text without tags, control characters or angle brackets, on one line. */
function plainText(s: string): string {
  return s
    .replace(/<[^>]*>/g, " ")
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cap(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Reads ADO's `message` from a failed response; null when the response is not JSON with text. */
async function adoMessage(res: Response): Promise<string | null> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return null;
  }
  const message = (body as { message?: unknown } | null)?.message;
  if (typeof message !== "string") return null;
  const text = plainText(message);
  return text === "" ? null : text;
}

export async function createFailureMessage(res: Response): Promise<string> {
  const fallback = `Azure DevOps returned ${res.status}`;
  const message = await adoMessage(res);
  if (!message) return fallback;
  const rule = RULE_ERROR.exec(message);
  if (rule && /Required|InvalidEmpty/i.test(rule[2])) {
    const field = cap(rule[1].trim(), MAX_FIELD_NAME);
    return `The field "${field}" is required for this type – fill it in in Azure DevOps or ask an admin to change the rule`;
  }
  return cap(`${fallback}: ${message}`, MAX_MESSAGE);
}
