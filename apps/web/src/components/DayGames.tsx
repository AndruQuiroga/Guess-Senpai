import Link from "next/link";
import { useId, type ReactNode } from "react";

import { isHeadlineGame, type GameDirectoryEntry } from "../config/games";
import type { DailyProgress, GameKey } from "../types/progress";
import {
  computeDailyScore,
  formatDailyScore,
  scoreGame,
} from "../utils/dailyScore";
import { getGameStatus, isGameFinished } from "../utils/gameAction";
import { buildDayShareText } from "../utils/share";
import { GameTile } from "./GameTile";
import { ShareButton } from "./share/ShareButton";
import { useShareDay } from "./share/ShareDay";

interface DayGamesProps {
  date: string;
  games: GameDirectoryEntry[];
  progress: DailyProgress;
  roundMaxima?: Partial<Record<GameKey, number[]>>;
  /** A past day: the tiles open that day's set. */
  archive?: boolean;
}

/**
 * One day's set: the headline games with their combined score, then every
 * other mode under "More puzzles" with only its own points.
 */
export function DayGames({
  date,
  games,
  progress,
  roundMaxima,
  archive = false,
}: DayGamesProps) {
  const shareDay = useShareDay(date);
  const headline = games.filter((game) => isHeadlineGame(game.gameKey));
  const more = games.filter((game) => !isHeadlineGame(game.gameKey));
  const score = computeDailyScore(
    headline.flatMap((game) => (game.gameKey ? [game.gameKey] : [])),
    progress,
    roundMaxima,
  );
  const tiles = { progress, day: archive ? date : undefined };
  const shareable = headline.some(
    (game) => game.gameKey && isGameFinished(progress[game.gameKey]),
  );
  const shareText = () =>
    buildDayShareText({
      ...shareDay(),
      games: games.flatMap((game) =>
        game.gameKey ? [{ key: game.gameKey, title: game.title }] : [],
      ),
      progress,
      roundMaxima,
    });

  return (
    <>
      {headline.length > 0 ? (
        <GameSection
          {...tiles}
          title="Daily puzzles"
          games={headline}
          note={
            <Link
              href="/how-to-play#daily-score"
              className="text-base text-muted underline"
            >
              Daily score{" "}
              <span className="whitespace-nowrap font-display text-lg font-bold text-paper">
                {formatDailyScore(score)}
              </span>
            </Link>
          }
        />
      ) : null}
      {shareable ? (
        <ShareButton
          label={archive ? "Share this day" : "Share today"}
          buildText={shareText}
        />
      ) : null}
      {more.length > 0 ? (
        <GameSection
          {...tiles}
          title="More puzzles"
          games={more}
          note={
            <span className="text-sm text-muted">
              Not part of the daily score
            </span>
          }
        />
      ) : null}
    </>
  );
}

function GameSection({
  title,
  note,
  games,
  progress,
  day,
}: {
  title: string;
  note: ReactNode;
  games: GameDirectoryEntry[];
  progress: DailyProgress;
  day?: string;
}) {
  const headingId = useId();
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2
          id={headingId}
          className="font-display text-xl font-bold tracking-tight text-paper"
        >
          {title}
        </h2>
        {note}
      </div>
      <ul
        aria-labelledby={headingId}
        className="grid list-none gap-3 p-0 sm:grid-cols-2"
      >
        {games.map((game) => {
          const entry = game.gameKey ? progress[game.gameKey] : undefined;
          return (
            <li key={game.slug} className="flex">
              <GameTile
                game={game}
                status={getGameStatus(entry)}
                points={game.gameKey ? pointsFor(game.gameKey, entry) : null}
                day={day}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Points once a game is over, or as soon as a round has earned some. */
function pointsFor(key: GameKey, entry: DailyProgress[GameKey]): number | null {
  const points = scoreGame(key, entry);
  return points > 0 || isGameFinished(entry) ? points : null;
}
