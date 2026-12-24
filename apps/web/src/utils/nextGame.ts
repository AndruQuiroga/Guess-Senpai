import { isHeadlineGame } from "../config/games";
import type { DailyProgress, GameKey } from "../types/progress";
import { isGameFinished } from "./gameAction";

/** The next unfinished game of a day's set, headline games first. */
export function pickNextGame(
  games: ReadonlyArray<{ slug: string; gameKey?: GameKey }>,
  progress: DailyProgress,
  currentSlug: string,
): string | null {
  const open = games.filter(
    (game) =>
      game.gameKey &&
      game.slug !== currentSlug &&
      !isGameFinished(progress[game.gameKey]),
  );
  const next = open.find((game) => isHeadlineGame(game.gameKey)) ?? open[0];
  return next?.slug ?? null;
}
