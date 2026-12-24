"use client";

import type { GameProgress } from "../hooks/usePuzzleProgress";
import type { AnidleGame as AnidlePayload } from "../types/puzzles";
import { GiveUp } from "./anidle/GiveUp";
import { GuessGrid } from "./anidle/GuessGrid";
import { GuessInput } from "./anidle/GuessInput";
import { HintStrip } from "./anidle/HintStrip";
import { anidleStake } from "./anidle/hints";
import { HintShop } from "./rounds/RoundUI";
import { POINTS_PER_GAME } from "../utils/dailyScore";
import { KnowledgeSummary } from "./anidle/KnowledgeSummary";
import { ResultCard } from "./anidle/ResultCard";
import type { AnidleEvaluationView } from "./anidle/tiles";
import { useAnidleGame } from "./anidle/useAnidleGame";

interface Props {
  mediaId: number;
  payload: AnidlePayload;
  initialProgress?: GameProgress;
  onProgressChange(state: GameProgress): void;
  registerRoundController?: (fn: (round: number) => void) => void;
  nextSlug?: string | null;
  accountDifficulty?: number;
  /** Cover of the answer, shown on the result card when no guess revealed it. */
  answerCoverImage?: string | null;
  /** Unlimited mode: shows "New puzzle" on the result card. */
  onNewPuzzle?: () => void;
  newPuzzleBusy?: boolean;
}

/** Thin composition: input first, hints below it, then the result and grid. */
export default function Anidle({
  mediaId,
  payload,
  initialProgress,
  onProgressChange,
  registerRoundController,
  nextSlug,
  answerCoverImage,
  onNewPuzzle,
  newPuzzleBusy,
}: Props) {
  const game = useAnidleGame({
    mediaId,
    payload,
    initialProgress,
    onProgressChange,
    registerRoundController,
  });
  const views = game.evaluations as (AnidleEvaluationView | null)[];
  const answerCover =
    views.find((entry) => entry?.correct)?.coverImage ??
    answerCoverImage ??
    null;

  return (
    // Wide: the layout lets the main column grow so all ten columns fit.
    <div data-layout="wide" className="space-y-5 text-paper">
      {!game.finished ? (
        <GuessInput
          value={game.guess}
          onValueChange={game.setGuess}
          fieldRef={game.guessFieldRef}
          submitting={game.submitting}
          onSubmit={game.handleSubmit}
          onFieldSubmit={game.handleFieldSubmit}
          showPrompt={game.attemptsUsed === 0}
          error={game.errorMessage}
          onUseTyped={game.submitAsTyped}
        />
      ) : null}
      {game.rules && !game.finished && game.attemptsUsed > 0 ? (
        <HintShop
          max={POINTS_PER_GAME}
          // What solving on the next guess would score (guesses and clues
          // both lower it); shown in the header badge.
          spent={
            POINTS_PER_GAME -
            anidleStake(
              POINTS_PER_GAME,
              game.rules.max_attempts,
              game.attemptsUsed,
              game.clueCost,
            )
          }
          onBuy={game.buyClue}
          clues={game.clues.map((clue) => {
            const remaining = clue.unlockAt - game.incorrectGuessCount;
            return {
              id: clue.id,
              label: clue.label,
              cost: clue.cost,
              bought: clue.bought,
              lockedReason:
                remaining > 0
                  ? `after ${remaining} more ${remaining === 1 ? "miss" : "misses"}`
                  : undefined,
            };
          })}
        />
      ) : null}
      {!game.finished && game.attemptsUsed > 0 ? (
        <GiveUp
          key={mediaId}
          onGiveUp={game.giveUp}
          disabled={game.submitting}
        />
      ) : null}
      <HintStrip hints={game.hints} />
      {game.outcome ? (
        <ResultCard
          outcome={game.outcome}
          answer={payload.answer}
          attempts={game.attemptsUsed}
          maxAttempts={game.maxAttempts}
          evaluations={game.evaluations}
          nextSlug={nextSlug}
          coverImage={answerCover}
          onNewPuzzle={onNewPuzzle}
          newPuzzleBusy={newPuzzleBusy}
        />
      ) : null}
      {game.hydrating ? null : <KnowledgeSummary evaluations={views} />}
      <GuessGrid
        evaluations={views}
        animateIndex={game.lastAddedIndex}
        hydrating={game.hydrating}
        hydrationProgress={game.hydrationProgress}
      />
    </div>
  );
}
