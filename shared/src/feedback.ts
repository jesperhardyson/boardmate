// Send feedback (bug reports and ideas): the surfaces it is opened from, and a feedback request (type, message,
// optional reply address and technical details) with its validation. Import by path ("@boardmate/shared/src/feedback")
// in the extension.

export const FEEDBACK_TYPES = ["bug", "idea", "other"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

/** Where the dialog was opened: the Boards hub, the Boardmate sidebar or the work item's field panel. */
export const FEEDBACK_SURFACES = ["hub", "sidebar", "field-panel"] as const;
export type FeedbackSurface = (typeof FEEDBACK_SURFACES)[number];

export const FEEDBACK_MAX_MESSAGE = 4000;
export const FEEDBACK_MAX_EMAIL = 254;
const MAX_VERSION = 32;
const MAX_USER_AGENT = 400;
/** The last error shown in the opener (its visible alert text), capped. */
export const FEEDBACK_MAX_ERROR = 500;

/** Only sent when the user ticks "Include technical details". */
export interface FeedbackTechnical {
  version?: string;
  surface?: FeedbackSurface;
  userAgent?: string;
  lastError?: string;
}

export interface FeedbackRequest {
  type: FeedbackType;
  message: string;
  /** The user's reply address, only when they typed one. */
  email?: string;
  projectId?: string;
  technical?: FeedbackTechnical;
}

/** The error code for when feedback can't be sent. */
export const FEEDBACK_UNAVAILABLE = "feedback-unavailable";
/** Where people can write when the form can't send. */
export const FEEDBACK_SUPPORT_EMAIL = "support@hardyson.se";

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A plain address: no spaces, control characters, angle brackets, quotes or commas (it ends up in reply_to), and a
// dot in the domain.
const EMAIL = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]{2,}$/;

export function isFeedbackEmail(s: string): boolean {
  return s.length <= FEEDBACK_MAX_EMAIL && EMAIL.test(s);
}

/** Single line, no control characters, capped (header-safe text for the email). */
function line(v: unknown, max: number): string | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
  return s || undefined;
}

function parseTechnical(raw: unknown): FeedbackTechnical | undefined | null {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const version = line(o.version, MAX_VERSION);
  const userAgent = line(o.userAgent, MAX_USER_AGENT);
  const lastError = line(o.lastError, FEEDBACK_MAX_ERROR);
  if (version === null || userAgent === null || lastError === null) return null;
  if (o.surface !== undefined && !(FEEDBACK_SURFACES as readonly unknown[]).includes(o.surface)) return null;
  const surface = o.surface as FeedbackSurface | undefined;
  return {
    ...(version ? { version } : {}),
    ...(surface ? { surface } : {}),
    ...(userAgent ? { userAgent } : {}),
    ...(lastError ? { lastError } : {}),
  };
}

/** The validated request (only the known fields, trimmed), or null for anything malformed. */
export function parseFeedbackRequest(raw: unknown): FeedbackRequest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (!(FEEDBACK_TYPES as readonly unknown[]).includes(o.type)) return null;
  if (typeof o.message !== "string") return null;
  const message = o.message.trim();
  if (!message || message.length > FEEDBACK_MAX_MESSAGE) return null;
  let email: string | undefined;
  if (o.email !== undefined) {
    if (typeof o.email !== "string") return null;
    const e = o.email.trim();
    if (e && !isFeedbackEmail(e)) return null;
    email = e || undefined;
  }
  if (o.projectId !== undefined && (typeof o.projectId !== "string" || !GUID.test(o.projectId))) return null;
  const technical = parseTechnical(o.technical);
  if (technical === null) return null;
  return {
    type: o.type as FeedbackType,
    message,
    ...(email ? { email } : {}),
    ...(typeof o.projectId === "string" ? { projectId: o.projectId } : {}),
    ...(technical ? { technical } : {}),
  };
}
