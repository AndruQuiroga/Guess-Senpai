import Daily from "../../../components/Daily";
import { GameNotReady } from "../../../components/GameNotReady";
import { DailyPuzzleResponse } from "../../../types/puzzles";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

const API_BASE =
  process.env.API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_BASE ||
  "http://localhost:8000";

async function fetchDailyPuzzles(): Promise<DailyPuzzleResponse | null> {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get("guesssenpai_session");
    const headers = sessionCookie
      ? { cookie: `guesssenpai_session=${sessionCookie.value}` }
      : undefined;
    const response = await fetch(`${API_BASE}/puzzles/today`, {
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

export default async function DailyPage() {
  const data = await fetchDailyPuzzles();
  if (!data) return <GameNotReady heading="Today" />;
  return <Daily data={data} />;
}
