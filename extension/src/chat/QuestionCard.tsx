import { useEffect, useRef, useState } from "preact/hooks";
import { checkQuestionCard, formatAnswers } from "@boardmate/shared/src/ask-user";
import { fill, t } from "../i18n/en-ask";
import type { Settled } from "./chat-persistence";

// The assistant's structured questions (ask_user, phase D): 1–3 questions, one at a time, with 2–4 options plus Other
// (free text), Back, Skip and Next / Send answers, and Cancel questions at any time. The keys (1–5 to pick, Enter for
// next, Esc to cancel) only act inside the card — no global handlers. Sending posts the answers as the user's next
// message; the card then stays with the answers. Everything from the stream is checked again (checkQuestionCard).

export interface QuestionCardProps {
  raw: unknown;
  /** The card's outcome (answered, answered in the chat, cancelled, or "expired" when restored unanswered). */
  settled?: Settled;
  /** A live card (not restored): the first choice takes focus when it appears. */
  live: boolean;
  onSettle: (s: Settled) => void;
  /** Sends the answers as the user's message. */
  onAnswer: (text: string) => void;
  onInvalid: () => void;
}

const OTHER = "\u0000other";
const MAX_OTHER = 200;

export function QuestionCard({ raw, settled, live, onSettle, onAnswer, onInvalid }: QuestionCardProps) {
  const [card] = useState(() => checkQuestionCard(raw));
  // An invalid card shows nothing; the chat then doesn't wait for it.
  useEffect(() => {
    if (!card) onInvalid();
  }, []);
  const [step, setStep] = useState(0);
  const [picks, setPicks] = useState<string[][]>([]);
  const [others, setOthers] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<boolean[]>([]);
  const root = useRef<HTMLElement>(null);
  const done = !!settled;
  // A new question (or the card's arrival) moves focus to its first choice, so the keys work at once.
  useEffect(() => {
    if (live && !done) root.current?.querySelector("input")?.focus();
  }, [step]);
  if (!card) return null;
  const total = card.questions.length;
  const head = (
    <div className="qc-head">
      <span className="qc-title">{t("ask.title")}</span>
      {done && settled.status === "cancelled" && <span className="qc-meta">{fill(t("ask.count"), { n: total })}</span>}
      {done && (
        <span className="qc-status">
          {t(settled.status === "expired" ? "ask.expired" : settled.status === "chat" ? "ask.chat" : settled.status === "cancelled" ? "ask.cancelled" : "ask.answered")}
          {settled.status === "answered" && settled.at && (
            <>
              {" · "}
              <time dateTime={new Date(settled.at).toISOString()}>{new Date(settled.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</time>
            </>
          )}
        </span>
      )}
    </div>
  );
  if (done) {
    return (
      <section className="msg proposal-msg qc is-done" aria-label={t("ask.title")}>
        <div className="qc-box">
          {head}
          {settled.answers && (
            <dl className="qc-answers">
              {settled.answers.map((x, i) => (
                <div key={i}>
                  <dt>{x.q}</dt>
                  <dd className={x.a === t("ask.skipped") ? "proposal-tone" : undefined}>{x.a}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </section>
    );
  }

  const q = card.questions[step];
  const options = [...q.options, { label: t("ask.other"), sub: t("ask.otherSub"), key: OTHER }];
  const picked = picks[step] ?? [];
  const keyOf = (o: { label: string; key?: string }) => o.key ?? o.label;
  const set = <T,>(list: T[], v: T) => Object.assign([...list], { [step]: v });
  const pick = (key: string) => {
    setPicks(set(picks, q.kind === "single" ? [key] : picked.includes(key) ? picked.filter((k) => k !== key) : [...picked, key]));
    setSkipped(set(skipped, false));
  };
  /** Each question's answer for the message (null = skipped) and as shown on the card. */
  const answerOf = (i: number, sk = skipped): string[] | null => {
    if (sk[i]) return null;
    const a = (picks[i] ?? []).map((k) => (k === OTHER ? (others[i] ?? "").trim().slice(0, MAX_OTHER) : k)).filter(Boolean);
    return a.length > 0 ? a : null;
  };
  const go = (sk = skipped) => {
    if (step < total - 1) return setStep(step + 1);
    const answers = card.questions.map((_, i) => answerOf(i, sk));
    onSettle({ status: "answered", answers: card.questions.map((x, i) => ({ q: x.title, a: answers[i]?.join(", ") ?? t("ask.skipped") })) });
    onAnswer(formatAnswers(card, answers));
  };
  const cancel = () => onSettle({ status: "cancelled" });
  const name = `qc-${step}-${q.title}`;

  return (
    <section
      ref={root}
      className="msg proposal-msg qc"
      aria-label={t("ask.title")}
      onKeyDown={(e) => {
        // An IME composition (e.g. Japanese input) owns its keys until it's done.
        if ((e as unknown as KeyboardEvent).isComposing || e.keyCode === 229) return;
        const typing = (e.target as HTMLElement).getAttribute("type") === "text";
        if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        } else if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "BUTTON") {
          e.preventDefault();
          go();
        } else if (!typing && /^[1-5]$/.test(e.key) && Number(e.key) <= options.length) {
          e.preventDefault();
          pick(keyOf(options[Number(e.key) - 1]));
        }
      }}
    >
      <div className="qc-box">
        <div className="qc-head">
          <span className="qc-title">{fill(t("ask.progress"), { n: step + 1, total })}</span>
          <span className="qc-bar" aria-hidden="true">
            {card.questions.map((_, i) => (
              <span key={i} className={i < step ? "is-done" : i === step ? "is-now" : undefined} />
            ))}
          </span>
          <button type="button" className="btn-link qc-cancel" onClick={cancel}>
            {t("ask.cancel")}
          </button>
        </div>
        <fieldset className="qc-q">
          <legend className="qc-legend">{q.title}</legend>
          {q.hint && <p className="proposal-tone qc-hint">{q.hint}</p>}
          <div className="qc-opts">
            {options.map((o) => {
              const key = keyOf(o);
              return (
                <label key={key} className={picked.includes(key) ? "qc-opt is-on" : "qc-opt"}>
                  <input type={q.kind === "single" ? "radio" : "checkbox"} name={name} checked={picked.includes(key)} onChange={() => pick(key)} />
                  <span className="qc-opt-text">
                    <span className="qc-opt-label">{o.label}</span>
                    {o.sub && <span className="qc-opt-sub">{o.sub}</span>}
                  </span>
                </label>
              );
            })}
          </div>
          {picked.includes(OTHER) && (
            <label className="create-field">
              <span>{t("ask.yourAnswer")}</span>
              <input type="text" maxLength={MAX_OTHER} value={others[step] ?? ""} onInput={(e) => setOthers(set(others, e.currentTarget.value))} />
            </label>
          )}
        </fieldset>
        <div className="qc-foot">
          <span className="proposal-tone qc-keys">{fill(t("ask.keys"), { n: options.length })}</span>
          <button type="button" className="btn-ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
            {t("ask.back")}
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              const sk = set(skipped, true);
              setSkipped(sk);
              go(sk);
            }}
          >
            {t("ask.skip")}
          </button>
          <button type="button" className="btn-primary" onClick={() => go()}>
            {t(step < total - 1 ? "ask.next" : "ask.send")}
          </button>
        </div>
      </div>
    </section>
  );
}
