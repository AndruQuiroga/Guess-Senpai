/** One day's set as `GET /puzzles/availability` describes it: no answers. */
export interface DailyIdentity {
  date: string;
  puzzle_id: string;
  rules_version: string;
  reset_at: string;
  available_modes: string[];
  round_max_points?: Record<string, number[]>;
}

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Today's puzzle date; days change at 00:00 UTC. */
export function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/** "October 1, 2026", or null when the pattern matched but no such day exists. */
export function formatDay(date: string): string | null {
  const day = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(day.getTime())
    ? null
    : new Intl.DateTimeFormat("en-US", {
        dateStyle: "long",
        timeZone: "UTC",
      }).format(day);
}

/** Null when the payload is not a complete identity. */
export function parseDailyIdentity(payload: unknown): DailyIdentity | null {
  if (!payload || typeof payload !== "object") return null;
  const daily = payload as DailyIdentity;
  return typeof daily.date === "string" &&
    DATE_PATTERN.test(daily.date) &&
    typeof daily.puzzle_id === "string" &&
    typeof daily.rules_version === "string" &&
    Number.isFinite(Date.parse(daily.reset_at)) &&
    Array.isArray(daily.available_modes)
    ? daily
    : null;
}
