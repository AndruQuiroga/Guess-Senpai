"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Anidle from "../Anidle";
import { AttemptMeter } from "../anidle/AttemptMeter";
import { StakeBadge, StakeProvider } from "../rounds/RoundUI";
import { GameShell } from "../GameShell";
import type { DailyProgress, GameProgress } from "../../types/progress";
import { AnidleGame } from "../../types/puzzles";
import { isGameFinished } from "../../utils/gameAction";
import {
  describeAnidleRules,
  getAnidleRules,
  type AnidleRules,
} from "../anidle/hints";

interface Props {
  slug: string;
  mediaId: number;
  payload: AnidleGame;
  progress?: GameProgress;
  dailyProgress?: DailyProgress;
  accountDifficulty?: number;
  difficultyHint?: number;
  onProgressChange: (state: GameProgress) => void;
  nextSlug?: string | null;
  answerCoverImage?: string | null;
}

const COMPARE_RULE =
  "Each guess is compared on year, score, popularity, episodes, format, source, genres, tags and studio. Green is a match, yellow is close, grey is wrong. Arrows point toward the answer.";

/** Rules shown behind the GameShell "?" button. */
function rulesCopy(rules: AnidleRules | null): string[] {
  if (rules) {
    return [
      ...describeAnidleRules(rules),
      "Invalid titles, repeated anime and failed requests cost no guess.",
      COMPARE_RULE,
      "Only the exact title wins here, so another season of the same show is a miss.",
      "The final guess can still win.",
    ];
  }
  return [
    "Guess the anime title. Each accepted title is one attempt and a wrong guess advances the round (three rounds).",
    COMPARE_RULE,
    "The first synopsis hint appears after 10 wrong guesses, then another every 2.",
  ];
}

export function AnidlePage({
  mediaId,
  payload,
  progress,
  accountDifficulty,
  difficultyHint,
  onProgressChange,
  nextSlug,
  answerCoverImage,
}: Props) {
  const controller = useRef<((round: number) => void) | null>(null);
  const [controllerReady, setControllerReady] = useState(false);

  const rules = getAnidleRules(payload);
  const totalRounds = useMemo(
    () => (rules ? rules.max_attempts : Math.max(payload.spec.length, 1)),
    [payload.spec.length, rules],
  );

  const clampDifficulty = useCallback(
    (value: number | undefined | null) => {
      if (typeof value !== "number" || Number.isNaN(value)) {
        return undefined;
      }
      const rounded = Math.round(value);
      return Math.max(1, Math.min(totalRounds, rounded));
    },
    [totalRounds],
  );

  const selectedDifficulty = clampDifficulty(accountDifficulty);
  const recommendedDifficulty = clampDifficulty(difficultyHint);
  const highlightDifficulty = selectedDifficulty ?? recommendedDifficulty ?? 1;
  // Rules v2 and v3 are one anime with a guess budget, so the header counts guesses.
  // Legacy rules keep the three-round header.
  const headerPosition = useCallback(
    (state?: GameProgress | null) => {
      if (!rules) return state?.round ?? highlightDifficulty;
      const accepted = state?.anidleHistory?.length ?? 0;
      const finished = isGameFinished({
        ...state,
        attemptLimit: rules.max_attempts,
      });
      return Math.min(finished ? accepted : accepted + 1, rules.max_attempts);
    },
    [highlightDifficulty, rules],
  );
  const [live, setLive] = useState(progress);
  const displayRound = headerPosition(live);
  const used = live?.anidleHistory?.length ?? 0;
  const finished = isGameFinished({
    ...live,
    attemptLimit: rules?.max_attempts,
  });

  useEffect(() => {
    controller.current = null;
    setControllerReady(false);
  }, [mediaId]);

  useEffect(() => {
    if (!controllerReady) return;
    if (progress?.completed) return;
    controller.current?.(highlightDifficulty);
  }, [controllerReady, highlightDifficulty, progress?.completed]);

  useEffect(() => {
    setLive(progress);
  }, [progress]);

  const handleProgressChange = useCallback(
    (state: GameProgress) => {
      setLive(state);
      onProgressChange(state);
    },
    [onProgressChange],
  );

  const registerController = useCallback((fn: (round: number) => void) => {
    controller.current = fn;
    setControllerReady(true);
  }, []);

  return (
    <div className="space-y-6">
      <StakeProvider>
        <GameShell
          title="Anidle"
          slug="anidle"
          rules={rulesCopy(rules)}
          status={
            rules ? (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <AttemptMeter
                  used={used}
                  max={rules.max_attempts}
                  hintAfter={rules.hint_after_incorrect}
                  position={displayRound}
                  finished={finished}
                />
                <StakeBadge />
              </span>
            ) : (
              <span>Round {displayRound}</span>
            )
          }
        >
          <Anidle
            mediaId={mediaId}
            payload={payload}
            initialProgress={progress}
            onProgressChange={handleProgressChange}
            registerRoundController={registerController}
            nextSlug={nextSlug}
            answerCoverImage={answerCoverImage}
            accountDifficulty={selectedDifficulty}
          />
        </GameShell>
      </StakeProvider>
    </div>
  );
}
