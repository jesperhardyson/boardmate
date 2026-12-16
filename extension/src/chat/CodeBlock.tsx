import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { t } from "../i18n/en-chat-lazy";
import { CopyIcon } from "../ui/icons";
import { copyText } from "./clipboard";
import { highlight, type Token } from "./highlight";

export { codeLang } from "./code-lang";

/** Longer blocks are collapsed to this many lines. */
const COLLAPSE_LINES = 25;
const COPY_FEEDBACK_MS = 1500;

/** The first `len` characters of the token list (the last token is cut if needed). */
function cut(tokens: Token[], len: number): Token[] {
  const out: Token[] = [];
  let n = 0;
  for (const tk of tokens) {
    if (n >= len) break;
    out.push(n + tk.text.length > len ? { text: tk.text.slice(0, len - n), kind: tk.kind } : tk);
    n += tk.text.length;
  }
  return out;
}

export interface CodeBlockProps {
  code: string;
  /** Sanitized label from codeLang ("" = none). */
  lang: string;
  /** The block is still streaming (unclosed fence): no copy button. */
  open: boolean;
}

/**
 * Code block with a language label, copy button, simple coloring and collapsing.
 * The code is untrusted: each token becomes a <span> with the text as its child, never
 * HTML. Copy always takes the raw code, all lines, even when the block is collapsed.
 */
export function CodeBlock({ code, lang, open }: CodeBlockProps) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const [expanded, setExpanded] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);

  const { tokens, lines, cutAt } = useMemo(() => {
    // cutAt: the line break after line COLLAPSE_LINES, if the block is longer.
    let lines = 1;
    let cutAt = -1;
    for (let i = code.indexOf("\n"); i !== -1; i = code.indexOf("\n", i + 1)) {
      if (++lines === COLLAPSE_LINES + 1) cutAt = i;
    }
    return { tokens: highlight(code, lang), lines, cutAt };
  }, [code, lang]);

  const copy = () =>
    copyText(code, (ok) => {
      setCopied(ok);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(null), COPY_FEEDBACK_MS);
    });

  const shown = expanded || cutAt < 0 ? tokens : cut(tokens, cutAt);
  return (
    <div className="code-block">
      <div className="code-head">
        {lang && <span className="code-lang">{lang}</span>}
        {copied !== null && (
          <span className="copy-feedback" role="status">
            {t(copied ? "chat.copied" : "chat.copyFailed")}
          </span>
        )}
        {!open && (
          <button
            type="button"
            className="btn-ghost btn-icon code-copy"
            aria-label={t("chat.copyCode")}
            title={t("chat.copyCode")}
            onClick={copy}
          >
            <CopyIcon />
          </button>
        )}
      </div>
      {/* Focusable: wide code scrolls sideways, and keyboard users scroll it with the arrow keys. */}
      <pre tabIndex={0}>
        <code>
          {shown.map((tk, i) =>
            tk.kind === "plain" ? (
              tk.text
            ) : (
              <span key={i} className={`tok-${tk.kind}`}>
                {tk.text}
              </span>
            ),
          )}
        </code>
      </pre>
      {cutAt >= 0 && (
        <button
          type="button"
          className="btn-ghost code-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? t("chat.codeShowLess") : t("chat.codeShowAll").replace("{n}", String(lines))}
        </button>
      )}
    </div>
  );
}
