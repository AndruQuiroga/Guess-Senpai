"use client";

import Link from "next/link";

import { DailyNotReady } from "../components/DailyNotReady";
import { DailyRolloverNotice } from "../components/DailyRolloverNotice";
import { DayGames } from "../components/DayGames";
import { GuestResultsOffer } from "../components/GuestResultsOffer";
import { UNLIMITED_ANIDLE_HREF } from "../config/games";
import { useAccount, useAccountStreak } from "../hooks/useAccount";
import {
  useDailyAvailability,
  useRuntimeGamesDirectory,
} from "../hooks/useDailyAvailability";
import {
  PuzzleProgressProvider,
  usePuzzleProgress,
} from "../hooks/usePuzzleProgress";
import { isGameFinished } from "../utils/gameAction";

export default function HomePage() {
  const { daily, published, error, refresh } = useDailyAvailability();
  if (published === false)
    return <DailyNotReady onReady={() => void refresh()} />;
  if (!daily)
    return (
      <div className="space-y-4">
        <h1 className="font-display text-3xl font-bold tracking-tight text-paper">
          Today
        </h1>
        <p role="status" className="text-base text-muted">
          {error
            ? "Couldn't load today's progress and availability."
            : "Loading today's puzzles…"}
        </p>
        {error && (
          <div className="flex flex-wrap gap-3">
            <button className="button" onClick={() => void refresh()}>
              Retry
            </button>
            <Link className="button button-primary" href="/games/anidle">
              Play Anidle
            </Link>
          </div>
        )}
      </div>
    );
  const date = daily.date;
  return (
    <PuzzleProgressProvider
      date={date}
      puzzleId={daily.puzzle_id}
      rulesVersion={daily.rules_version}
    >
      <DailyRolloverNotice date={date} />
      <Today date={date} />
    </PuzzleProgressProvider>
  );
}

/** "3 day streak", with a nudge while today still needs a finished game. */
function StreakLine({ finishedToday }: { finishedToday: boolean }) {
  const { account, loading, resolved, error: accountError } = useAccount();
  const { streak, error: streakError } = useAccountStreak();
  const className = "text-base text-muted";

  if (accountError || (account.authenticated && streakError))
    return <p className={className}>Streak unavailable</p>;
  if (loading && !resolved) return <p className={className}>Loading streak…</p>;
  if (!account.authenticated)
    return (
      <p className={className}>
        {finishedToday ? null : "Playing as a guest. "}
        <Link href="/login" className="font-semibold text-paper underline">
          Sign in
        </Link>{" "}
        {finishedToday
          ? "to keep your streak."
          : "to keep a streak and play on any device."}
      </p>
    );

  // This device can be a moment ahead of the server after a finished game.
  const nudge = !streak.playedToday && !finishedToday;
  if (streak.count === 0)
    return nudge ? (
      <p className={className}>Finish any puzzle today to start a streak.</p>
    ) : null;
  return (
    <p className={className}>
      <span className="font-semibold text-paper">
        {streak.count} day streak
      </span>
      {nudge ? " · Finish any puzzle today to keep it going." : null}
    </p>
  );
}

function Today({ date }: { date: string }) {
  const { daily } = useDailyAvailability();
  const { progress, guestGames, acceptGuestGames, declineGuestGames } =
    usePuzzleProgress(date);
  const games = useRuntimeGamesDirectory();
  const day = new Intl.DateTimeFormat("en", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="font-display text-3xl font-bold tracking-tight text-paper">
          Today
        </h1>
        <p className="text-sm text-muted">{day} · Resets 00:00 UTC</p>
        <StreakLine
          finishedToday={games.some(
            (game) => game.gameKey && isGameFinished(progress[game.gameKey]),
          )}
        />
      </header>

      {guestGames ? (
        <GuestResultsOffer
          games={games.filter(
            (game) => game.gameKey && guestGames[game.gameKey],
          )}
          onAccept={acceptGuestGames}
          onDecline={declineGuestGames}
        />
      ) : null}

      <DayGames
        date={date}
        games={games}
        progress={progress}
        roundMaxima={daily?.round_max_points}
      />

      <p className="text-base text-muted">
        Want more?{" "}
        <Link
          href={UNLIMITED_ANIDLE_HREF}
          className="font-semibold text-paper underline"
        >
          Play Unlimited Anidle →
        </Link>
      </p>
    </div>
  );
}
