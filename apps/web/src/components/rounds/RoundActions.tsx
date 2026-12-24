"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { TitleGuessSelection } from "../games/TitleGuessField";

/**
 * How a round is being sent in:
 * - "answer": the normal button; every title must come from the list.
 * - "as-typed": confirmed free text, only offered while search is down.
 * - "give-up": "I don't know"; blanks score 0 and filled fields still count.
 */
export type SubmitMode = "answer" | "as-typed" | "give-up";

export interface RoundNotice {
  text: string;
  /** Offer to send the typed text anyway. */
  allowTyped?: boolean;
}

/** Asked before typed text is sent while title search is down. */
export const SEARCH_DOWN_TEXT =
  "Title search isn't working right now, so we can't check the spelling. Use what you typed?";

/** Why these titles can't be locked in yet; null when they can. */
export function refuseTitles(
  selections: Array<TitleGuessSelection | null>,
  mode: SubmitMode,
): RoundNotice | null {
  if (mode === "give-up") return null;
  const unresolved = selections.filter(
    (selection) => selection && !selection.resolved,
  );
  if (unresolved.some((selection) => !selection?.searchUnavailable)) {
    return { text: "Pick a title from the list." };
  }
  if (unresolved.length > 0 && mode !== "as-typed") {
    return {
      text: SEARCH_DOWN_TEXT,
      allowTyped: true,
    };
  }
  return null;
}

/** Busy and error state around a round's single submission. */
export function useRoundSubmission(fallbackError: string) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<RoundNotice | null>(null);
  const busyRef = useRef(false);

  const run = useCallback(
    async (work: () => Promise<void>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setNotice(null);
      try {
        await work();
      } catch (caught) {
        setNotice({
          text: caught instanceof Error ? caught.message : fallbackError,
        });
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [fallbackError],
  );

  return { busy, notice, setNotice, run };
}

/** The round's buttons: lock in, or give up after one confirmation. */
export function RoundActions({
  busy,
  notice,
  onSubmit,
  submitLabel = "Lock in answer",
  hasAnswer,
  note,
}: {
  busy: boolean;
  notice: RoundNotice | null;
  onSubmit(mode: SubmitMode): void;
  submitLabel?: string;
  /** Something is filled in, so giving up still counts it. */
  hasAnswer: boolean;
  note?: ReactNode;
}) {
  const [confirming, setConfirming] = useState(false);
  const giveUpRef = useRef<HTMLButtonElement>(null);
  const keepTryingRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    if (confirming) keepTryingRef.current?.focus();
    else if (wasConfirming.current) giveUpRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  const secondary =
    "button border border-line-strong bg-panel text-paper hover:bg-hover disabled:opacity-60";

  return (
    <div className="space-y-3">
      {notice ? (
        <div
          role="alert"
          className="space-y-2 rounded-md border border-danger bg-danger-soft px-3 py-2 text-sm text-danger-ink"
        >
          <p>{notice.text}</p>
          {notice.allowTyped ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onSubmit("as-typed")}
              className={secondary}
            >
              Use it as typed
            </button>
          ) : null}
        </div>
      ) : null}
      {confirming ? (
        <div
          role="group"
          aria-label="Give up this round?"
          className="space-y-3 rounded-md border border-line-strong bg-panel p-3"
        >
          <p className="text-sm text-paper">
            Give up this round and see the answer?{" "}
            {hasAnswer
              ? "What you filled in still counts, and blanks score 0."
              : "It scores 0."}
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              ref={keepTryingRef}
              type="button"
              disabled={busy}
              onClick={() => setConfirming(false)}
              className={secondary}
            >
              Keep trying
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onSubmit("give-up")}
              className="button button-primary disabled:opacity-60"
            >
              {busy ? "Checking…" : "Show the answer"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => onSubmit("answer")}
            className="button button-primary disabled:opacity-60"
          >
            {busy ? "Checking…" : submitLabel}
          </button>
          <button
            ref={giveUpRef}
            type="button"
            disabled={busy}
            onClick={() => setConfirming(true)}
            className={secondary}
          >
            I don&apos;t know
          </button>
          {note ? <p className="text-sm text-muted">{note}</p> : null}
        </div>
      )}
    </div>
  );
}
