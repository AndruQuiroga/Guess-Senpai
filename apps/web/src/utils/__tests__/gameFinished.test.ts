import { describe, expect, it } from "vitest";

import { mergeProgress } from "../../hooks/usePuzzleProgress";
import type { GameProgress } from "../../types/progress";
import {
  getGameAction,
  getGameOutcome,
  getGameStatus,
  isGameFinished,
} from "../gameAction";
import { scoreGame } from "../dailyScore";

const gaveUp: GameProgress = {
  completed: false,
  round: 1,
  guesses: ["Naruto"],
  anidleHistory: [{ guess: "Naruto" }],
  attemptLimit: 20,
  gaveUp: true,
};

describe("finished games", () => {
  it("treats giving up as finished, unsolved and worth nothing", () => {
    expect(getGameOutcome(gaveUp)).toBe("gave-up");
    expect(isGameFinished(gaveUp)).toBe(true);
    expect(getGameAction(gaveUp)).toBe("results");
    expect(getGameStatus(gaveUp)).toBe("gave-up");
    expect(scoreGame("anidle", gaveUp)).toBe(0);
  });

  it("does not let an unfinished copy undo giving up, but a solve wins", () => {
    const further: GameProgress = {
      ...gaveUp,
      gaveUp: undefined,
      guesses: ["Naruto", "Bleach"],
    };
    const solved: GameProgress = { ...further, completed: true };
    expect(mergeProgress({ anidle: gaveUp }, { anidle: further }).anidle).toBe(
      gaveUp,
    );
    expect(mergeProgress({ anidle: gaveUp }, { anidle: solved }).anidle).toBe(
      solved,
    );
  });

  it("calls a played round game finished, not solved", () => {
    const played: GameProgress = {
      completed: true,
      round: 3,
      guesses: [],
      rounds: [{ round: 1, guesses: [], completed: true, points: 0 }],
    };
    expect(getGameStatus(played)).toBe("finished");
  });
});
