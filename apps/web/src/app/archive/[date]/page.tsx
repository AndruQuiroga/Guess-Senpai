import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import {
  DATE_PATTERN,
  formatDay,
  parseDailyIdentity,
  utcToday,
  type DailyIdentity,
} from "../../../utils/dailyIdentity";
import { ArchiveDay } from "./ArchiveDay";

const API_BASE =
  process.env.API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_BASE ||
  "http://localhost:8000";

interface Props {
  params: Promise<{ date: string }>;
}

function formatDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Only the date: the day's puzzles hold the answers. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { date } = await params;
  const day = DATE_PATTERN.test(date) ? formatDay(date) : null;
  if (!day) return { title: "Archive" };
  return {
    title: `Puzzles from ${day}`,
    description: `Play the GuessSenpai puzzles from ${day}. Past days are just for fun and don't count for your streak.`,
  };
}

/** The day's metadata, "missing" when it has no set, or "error". */
async function fetchDay(
  date: string,
): Promise<DailyIdentity | "missing" | "error"> {
  try {
    const response = await fetch(`${API_BASE}/puzzles/availability?d=${date}`, {
      cache: "no-store",
    });
    if (response.status === 404 || response.status === 400) return "missing";
    if (!response.ok) return "error";
    const payload: unknown = await response.json();
    if ((payload as { published?: unknown } | null)?.published === false)
      return "missing";
    const day = parseDailyIdentity(payload);
    return day?.date === date ? day : "error";
  } catch (error) {
    console.error("Failed to fetch archive day", error);
    return "error";
  }
}

export default async function ArchiveDayPage({ params }: Props) {
  const { date } = await params;
  if (!DATE_PATTERN.test(date)) notFound();
  if (date === utcToday()) redirect("/");
  const day = await fetchDay(date);
  if (day === "missing") notFound();

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <Link
          href={`/archive?selected=${date}`}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-muted hover:text-paper"
        >
          ← Archive
        </Link>
        <h1 className="font-display text-3xl font-bold tracking-tight text-paper">
          {day === "error" ? "Archive" : formatDate(date)}
        </h1>
        {day === "error" ? null : (
          <p className="text-base text-muted">
            Past days are just for fun and don&apos;t count for your streak.
          </p>
        )}
      </header>
      {day === "error" ? (
        <div className="panel flex flex-col items-start gap-4 p-6">
          <p className="text-base text-muted">
            Couldn&apos;t load this day&apos;s puzzles. Your saved progress is
            kept.
          </p>
          <a href={`/archive/${date}`} className="button button-primary">
            Try again
          </a>
        </div>
      ) : (
        <ArchiveDay day={day} />
      )}
    </div>
  );
}
