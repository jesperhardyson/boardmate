// Paths and binary files for the code tools. Same traversal protection as
// the repo source's .md paths (docs/repo-source.ts), without the .md requirement.

const MAX_PATH = 1000;

function hasDotDotSegment(path: string): boolean {
  return path.split(/[\\/]/).includes("..");
}

/** Safe repo path with a leading "/", or null: "\0", ".." segments (with "/" and "\"),
 * %2e%2e-encoded traversal, invalid %-encoding and overly long paths are rejected (fail closed). */
export function safeCodePath(raw: unknown): string | null {
  if (typeof raw !== "string" || raw === "") return null;
  const path = raw.startsWith("/") ? raw : `/${raw}`;
  if (path.length > MAX_PATH || path.includes("\0")) return null;
  if (path.toLowerCase().includes("%2e%2e") || hasDotDotSegment(path)) return null;
  try {
    if (hasDotDotSegment(decodeURIComponent(path))) return null;
  } catch {
    return null;
  }
  return path;
}

const BINARY_EXTENSIONS = new Set(
  "png jpg jpeg gif bmp ico webp zip gz tar 7z rar dll exe pdb so dylib pdf woff woff2 ttf otf eot jar class nupkg mp4 mp3".split(" "),
);

/** Known binary file extensions (case-insensitive). */
export function isBinaryPath(path: string): boolean {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 && BINARY_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/** Content with "\0" near the start counts as binary. */
export function looksBinary(content: string): boolean {
  return content.slice(0, 8000).includes("\0");
}
