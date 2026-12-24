import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import type { Metadata } from "next";

import { PuzzleSlugContent } from "../../../components/puzzle-pages";
import type { DailyPuzzleResponse } from "../../../types/puzzles";
import { findPuzzleSlug } from "./slugs";
import { findGameConfig } from "../../../config/games";
import {
  DATE_PATTERN,
  formatDay,
  utcToday,
} from "../../../utils/dailyIdentity";
import { GameNotReady } from "../../../components/GameNotReady";
import { GameUnavailable } from "../../../components/GameUnavailable";
import { ShareDayProvider } from "../../../components/share/ShareDay";
import { PuzzleProgressProvider } from "../../../hooks/usePuzzleProgress";

import { DailyRolloverNotice } from "../../../components/DailyRolloverNotice";
import { ArchiveDayNote } from "../../../components/ArchiveDayNote";

export const dynamic = "force-dynamic";

const API_BASE =
  process.env.API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_BASE ||
  "http://localhost:8000";

/** `?d=YYYY-MM-DD` opens that day's set (archive); otherwise today's. */
async function fetchDailyPuzzles(
  day?: string,
): Promise<DailyPuzzleResponse | null> {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get("guesssenpai_session");
    const headers = sessionCookie
      ? { cookie: `guesssenpai_session=${sessionCookie.value}` }
      : undefined;
    const query = day ? `?d=${encodeURIComponent(day)}` : "";
    const response = await fetch(`${API_BASE}/puzzles/today${query}`, {
      cache: "no-store",
      headers,
      // A stored set answers at once. While one is still being built, show the
      // not-ready screen instead of a blank page; the build carries on.
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      console.error("Failed to fetch puzzles", await response.text());
      return null;
    }
    return (await response.json()) as DailyPuzzleResponse;
  } catch (error) {
    console.error("Error fetching puzzles", error);
    return null;
  }
}

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ d?: string | string[] }>;
}

async function requestedDay({
  searchParams,
}: PageProps): Promise<string | undefined> {
  const requested = (await searchParams)?.d;
  return typeof requested === "string" && DATE_PATTERN.test(requested)
    ? requested
    : undefined;
}

/** Only the game's own name and rules: the day's puzzle holds the answers. */
export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const { slug } = await props.params;
  const game = findGameConfig(slug);
  if (!game) return { title: "Page not found" };
  const day = await requestedDay(props);
  const past = day && day < utcToday() ? formatDay(day) : null;
  return {
    title: past ? `${game.title}, ${past}` : game.title,
    description: game.description ?? game.tagline,
  };
}

export default async function PuzzleGamePage(props: PageProps) {
  const { slug } = await props.params;
  const day = await requestedDay(props);
  const slugDefinition = findPuzzleSlug(slug);

  if (!slugDefinition) {
    // Known but unplayable modes (e.g. coming soon) get a friendly page;
    // anything else is a real 404.
    const known = findGameConfig(slug);
    if (known) {
      return <GameUnavailable title={known.title} />;
    }
    notFound();
  }

  const data = await fetchDailyPuzzles(day);
  const today = new Date().toISOString().slice(0, 10);
  const isArchiveDay = Boolean(data?.date) && data!.date < today;
  const isTodayMissing = !data && (!day || day === today);

  const pageContent = (
    <div className="space-y-4">
      {data ? null : (
        <h1 className="font-display text-3xl font-bold tracking-tight text-paper">
          {slugDefinition.title}
        </h1>
      )}

      {data && !isArchiveDay ? <DailyRolloverNotice date={data.date} /> : null}
      {data && isArchiveDay ? <ArchiveDayNote date={data.date} /> : null}
      {isTodayMissing ? (
        <GameNotReady />
      ) : (
        <PuzzleSlugContent data={data} slug={slugDefinition} />
      )}
    </div>
  );

  if (!data?.date) {
    return pageContent;
  }

  return (
    <PuzzleProgressProvider
      date={data.date}
      puzzleId={data.puzzle_id}
      rulesVersion={data.rules_version}
    >
      <ShareDayProvider date={data.date}>{pageContent}</ShareDayProvider>
    </PuzzleProgressProvider>
  );
}
