"use client";

import Link from "next/link";

import type { AnidleGuessEvaluation } from "../../types/anidle";
import type { GameOutcome } from "../../utils/gameAction";
import { getPuzzleTitleFromSlug } from "../../utils/puzzleTitles";
import {
  buildAnidleShareText,
  buildPracticeShareText,
} from "../../utils/share";
import { useNextPuzzleLink } from "../NextPuzzleButton";
import { ShareButton } from "../share/ShareButton";
import { useShareDay } from "../share/ShareDay";
import { evaluationTones, TONE_SWATCH } from "./tiles";

type FinishedOutcome = NonNullable<GameOutcome>;

interface ResultCardProps {
  outcome: FinishedOutcome;
  answer: string;
  attempts: number;
  /** Attempt budget; null for legacy unlimited play. */
  maxAttempts: number | null;
  evaluations: (AnidleGuessEvaluation | null)[];
  nextSlug?: string | null;
  coverImage?: string | null;
  /**
   * Unlimited practice: the primary action is a "New puzzle" button instead of
   * the link to the next daily mode, and the share text is not about today.
   */
  onNewPuzzle?: () => void;
  newPuzzleBusy?: boolean;
}

const guessCount = (attempts: number) =>
  `${attempts} ${attempts === 1 ? "guess" : "guesses"}`;

/** Shared by every way Anidle can end; reveals the answer. */
export function ResultCard({
  outcome,
  answer,
  attempts,
  maxAttempts,
  evaluations,
  nextSlug,
  coverImage,
  onNewPuzzle,
  newPuzzleBusy = false,
}: ResultCardProps) {
  const shareDay = useShareDay();
  const solved = outcome === "solved";
  const headline = solved
    ? maxAttempts
      ? `Solved in ${attempts}/${maxAttempts}`
      : `Solved in ${attempts} ${attempts === 1 ? "attempt" : "attempts"}`
    : outcome === "gave-up"
      ? `Gave up after ${guessCount(attempts)}`
      : "Out of guesses";
  const nextTitle = getPuzzleTitleFromSlug(nextSlug);
  const nextLink = useNextPuzzleLink(nextSlug);
  const rows = evaluations.filter((entry): entry is AnidleGuessEvaluation =>
    Boolean(entry),
  );

  const shareText = () => {
    const result = { outcome, attempts, maxAttempts };
    return onNewPuzzle
      ? buildPracticeShareText(result)
      : buildAnidleShareText(shareDay(), result, evaluations);
  };

  return (
    <section className="space-y-4 rounded-md border border-signal-deep bg-signal-soft p-4">
      <div
        className="flex flex-wrap items-start gap-4 sm:flex-nowrap"
        role="status"
        aria-live="polite"
      >
        {coverImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverImage}
            alt=""
            width={72}
            height={100}
            className="h-24 w-[4.5rem] shrink-0 rounded-sm object-cover"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-signal-text">
            {headline}
            {solved ? null : " · Answer revealed"}
          </p>
          <p className="mt-1 break-words font-display text-2xl font-bold text-paper">
            {answer}
          </p>
        </div>
        {rows.length > 0 ? (
          <div
            role="img"
            aria-label={`Your ${rows.length} ${rows.length === 1 ? "guess" : "guesses"} as colour rows`}
            className="grid w-full shrink-0 gap-0.5 sm:w-auto"
          >
            {rows.map((entry, index) => (
              <div key={index} className="flex gap-0.5">
                {evaluationTones(entry).map((tone, column) => (
                  <span
                    key={column}
                    data-tone={tone}
                    className={`h-2.5 w-2.5 rounded-sm ${TONE_SWATCH[tone]}`}
                  />
                ))}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {onNewPuzzle ? (
          <button
            type="button"
            className="button button-primary"
            onClick={onNewPuzzle}
            disabled={newPuzzleBusy}
          >
            New puzzle
            <span aria-hidden>→</span>
          </button>
        ) : (
          <Link href={nextLink.href} className="button button-primary">
            {nextSlug ? "Next puzzle" : nextLink.label}
            {nextTitle ? <span className="sr-only">: {nextTitle}</span> : null}
            <span aria-hidden>→</span>
          </Link>
        )}
        <ShareButton buildText={shareText} />
      </div>
    </section>
  );
}
