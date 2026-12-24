"use client";

import { DayGames } from "../../../components/DayGames";
import { GAMES_DIRECTORY } from "../../../config/games";
import {
  PuzzleProgressProvider,
  usePuzzleProgress,
} from "../../../hooks/usePuzzleProgress";
import type { DailyIdentity } from "../../../utils/dailyIdentity";

/** One past day: the same tiles as Today, from metadata without answers. */
export function ArchiveDay({ day }: { day: DailyIdentity }) {
  return (
    <PuzzleProgressProvider
      date={day.date}
      puzzleId={day.puzzle_id}
      rulesVersion={day.rules_version}
    >
      <ArchiveDayGames day={day} />
    </PuzzleProgressProvider>
  );
}

function ArchiveDayGames({ day }: { day: DailyIdentity }) {
  const { progress } = usePuzzleProgress(day.date);
  return (
    <DayGames
      archive
      date={day.date}
      games={GAMES_DIRECTORY.filter(
        (game) => game.gameKey && day.available_modes.includes(game.gameKey),
      )}
      progress={progress}
      roundMaxima={day.round_max_points}
    />
  );
}
