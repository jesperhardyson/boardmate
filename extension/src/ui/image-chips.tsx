import type { ReactNode } from "react";
import { splitImageTokens } from "@boardmate/shared";

/**
 * Image markers (`[image N]`, the shared marker format) as "Image N" chips where the image goes.
 * The images themselves are never loaded here. A marker without an image (N > `count`) or a repeat (`seen`) isn't shown,
 * same as when writing. Shared by the field panel and the chat's field card.

 */
export function withImageChips(text: string, label: (n: number) => string, count = Infinity, seen = new Set<number>()): ReactNode {
  const parts = splitImageTokens(text);
  if (parts.every((p) => typeof p === "string")) return text;
  return parts.map((p, i) => {
    if (typeof p === "string") return p;
    if (p > count || seen.has(p)) return null;
    seen.add(p);
    return (
      <span key={i} className="img-chip">
        {label(p)}
      </span>
    );
  });
}
