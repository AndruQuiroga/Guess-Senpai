export type ProgressForAction = {
  completed?: boolean;
  guesses?: string[];
  rounds?: Array<{
    guesses?: string[];
    points?: number;
    completed?: boolean;
  }>;
  /** Accepted Anidle guesses; length is the accepted-attempt count. */
  anidleHistory?: unknown[];
  /** Attempt budget recorded by rules-v2 Anidle. Absent for legacy play. */
  attemptLimit?: number;
  /** Anidle ended by the player. */
  gaveUp?: boolean;
};

export type GameOutcome = "solved" | "exhausted" | "gave-up" | null;

/**
 * Single source of truth for "ran out of guesses" outside the game itself.
 * Exhaustion keeps `completed === false` (it is never a solve) but means the
 * answer is revealed and entry is closed. Anidle.tsx derives the same state
 * from its live rules payload; the budget is persisted as `attemptLimit`.
 */
export function isProgressExhausted(
  progress?: ProgressForAction | null,
): boolean {
  if (!progress || progress.completed) return false;
  const limit = progress.attemptLimit;
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 1) {
    return false;
  }
  const accepted = progress.anidleHistory?.length ?? 0;
  return accepted >= limit;
}

/**
 * Finished means solved, out of guesses or given up (answer revealed, entry
 * closed). Mirrored by `GameProgressPayload.is_finished` in the API.
 */
export function getGameOutcome(
  progress?: ProgressForAction | null,
): GameOutcome {
  if (progress?.completed) return "solved";
  if (progress?.gaveUp) return "gave-up";
  return isProgressExhausted(progress) ? "exhausted" : null;
}

export function isGameFinished(progress?: ProgressForAction | null): boolean {
  return getGameOutcome(progress) !== null;
}

export function getGameAction(
  progress?: ProgressForAction | null,
): "play" | "resume" | "results" {
  if (getGameOutcome(progress)) return "results";
  const hasGuesses =
    (progress?.guesses?.length ?? 0) > 0 ||
    (progress?.rounds ?? []).some(
      // A round given up on has no guess, but was played.
      (round) => round.completed || (round.guesses?.length ?? 0) > 0,
    );
  return hasGuesses ? "resume" : "play";
}

/** Short status text for lists: "Solved", "Out of guesses", etc. */
export function getGameStatusLabel(
  progress?: ProgressForAction | null,
): string {
  const status = getGameStatus(progress);
  return status === "new" ? "Available" : GAME_STATUS_TEXT[status];
}

export type GameStatus =
  "new" | "in-progress" | "solved" | "finished" | "out-of-guesses" | "gave-up";

/** Navigation/tile status for today's progress in one mode. */
export function getGameStatus(progress?: ProgressForAction | null): GameStatus {
  const outcome = getGameOutcome(progress);
  // A round game is over once every round is played, whatever it scored.
  if (outcome === "solved")
    return (progress?.rounds ?? []).some((round) => round.points !== undefined)
      ? "finished"
      : "solved";
  if (outcome === "gave-up") return "gave-up";
  if (outcome === "exhausted") return "out-of-guesses";
  return getGameAction(progress) === "resume" ? "in-progress" : "new";
}

export const GAME_STATUS_TEXT: Record<GameStatus, string> = {
  new: "New",
  "in-progress": "In progress",
  solved: "Solved",
  finished: "Finished",
  "out-of-guesses": "Out of guesses",
  "gave-up": "Gave up",
};
