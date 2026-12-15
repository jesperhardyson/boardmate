import type { ReactNode } from "react";
import { markdownTree } from "@boardmate/shared/src/markdown-html";

/**
 * The model's markdown as it's written to an HTML field (same parsing as markdownToHtml), built as elements —
 * never via innerHTML. The tags are only the allowlist's (p ul ol li strong em h3 br); the text is text.
 * `renderText` transforms a piece of text (e.g. image markers into chips). Shared by the chat's cards and Break down.

 */
export function MarkdownPreview({ text, className, renderText = (s) => s }: { text: string; className: string; renderText?: (s: string) => ReactNode }) {
  return (
    <div className={className}>
      {markdownTree<ReactNode>(
        text,
        (tag, kids) => {
          const Tag = tag as "p";
          return <Tag>{kids}</Tag>;
        },
        renderText,
      )}
    </div>
  );
}
