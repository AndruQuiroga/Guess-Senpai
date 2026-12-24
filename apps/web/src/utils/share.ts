import { evaluationTones, type Tone } from "../components/anidle/tiles";
import { formatPoints, ROUND_POINTS } from "../components/rounds/scoring";
import { isHeadlineGame } from "../config/games";
import type { AnidleGuessEvaluation } from "../types/anidle";
import type { DailyProgress, GameKey, GameProgress } from "../types/progress";
import { computeDailyScore, formatDailyScore, scoreGame } from "./dailyScore";
import { getGameOutcome, type GameOutcome } from "./gameAction";

/**
 * Every text a player can share. Spoiler-free by construction: these only read
 * points, guess counts and match colours, never a title, answer or image.
 */

/**
 * The colours are never the only signal: every line also says the result in
 * words or numbers, and the three squares differ in brightness.
 */
const SQUARE: Record<Tone, string> = {
  correct: "🟩",
  close: "🟨",
  wrong: "⬛",
};
const UNPLAYED = "⬜";

/** Rows of the Anidle grid, counted from the last guess. */
export const MAX_GRID_ROWS = 6;

export interface ShareDay {
  /** YYYY-MM-DD, the day the puzzles belong to. */
  date: string;
  /** A past day: named with its year, linked to itself, and no streak. */
  archive: boolean;
  /** Current streak; left out when null or 0, and on archive days. */
  streak?: number | null;
  /** Site origin, with or without a trailing slash. */
  siteUrl: string;
}

export interface ShareGame {
  key: GameKey;
  title: string;
}

export interface ShareRound {
  /** Null for a round that has not been played. */
  points: number | null;
  max: number;
}

export interface AnidleResult {
  outcome: NonNullable<GameOutcome>;
  attempts: number;
  /** Null for legacy play without a guess limit. */
  maxAttempts: number | null;
}

const guessCount = (attempts: number) =>
  `${attempts} ${attempts === 1 ? "guess" : "guesses"}`;

function siteLink(siteUrl: string, path = ""): string {
  return `${siteUrl.replace(/\/+$/, "")}/${path}`;
}

function heading({ date, archive }: ShareDay): string {
  const day = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(archive ? { year: "numeric" as const } : {}),
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
  return `GuessSenpai · ${archive ? "Archive · " : ""}${day}`;
}

function streakLine({ archive, streak }: ShareDay): string[] {
  return !archive && streak ? [`🔥 ${streak} day streak`] : [];
}

function footer(day: ShareDay): string[] {
  return [
    ...streakLine(day),
    siteLink(day.siteUrl, day.archive ? `archive/${day.date}` : ""),
  ];
}

function anidleLine({ outcome, attempts, maxAttempts }: AnidleResult): string {
  if (outcome === "gave-up")
    return `Anidle: gave up after ${guessCount(attempts)} ${SQUARE.wrong}`;
  if (outcome === "exhausted")
    return `Anidle X/${maxAttempts ?? attempts} ${SQUARE.wrong}`;
  return maxAttempts
    ? `Anidle ${attempts}/${maxAttempts} ${SQUARE.correct}`
    : `Anidle: solved in ${guessCount(attempts)} ${SQUARE.correct}`;
}

function roundSquare({ points, max }: ShareRound): string {
  if (points === null) return UNPLAYED;
  if (points <= 0) return SQUARE.wrong;
  return points >= max ? SQUARE.correct : SQUARE.close;
}

function roundsLine(title: string, rounds: ShareRound[], points: number) {
  return [title, rounds.map(roundSquare).join(""), formatPoints(points)]
    .filter(Boolean)
    .join(" ");
}

function storedAnidle(progress?: GameProgress): AnidleResult | null {
  const outcome = getGameOutcome(progress);
  if (!progress || !outcome) return null;
  return {
    outcome,
    attempts: progress.anidleHistory?.length || progress.guesses.length,
    maxAttempts: progress.attemptLimit ?? null,
  };
}

/** Null when no round was played. */
function storedRounds(
  progress?: GameProgress,
  roundMaxima?: number[],
): ShareRound[] | null {
  const rounds = [...(progress?.rounds ?? [])].sort(
    (a, b) => a.round - b.round,
  );
  if (rounds.some((round) => typeof round.points === "number"))
    return rounds.map((round) => {
      const max = round.result?.max;
      return {
        points: round.points ?? null,
        max:
          typeof max === "number"
            ? max
            : (roundMaxima?.[round.round - 1] ?? ROUND_POINTS),
      };
    });
  // Finished before rounds had points: a total, but no squares to show.
  return progress?.completed ? [] : null;
}

function dayLine(
  { key, title }: ShareGame,
  progress?: GameProgress,
  roundMaxima?: number[],
): string | null {
  if (key === "anidle") {
    const result = storedAnidle(progress);
    return result ? anidleLine(result) : null;
  }
  const rounds = storedRounds(progress, roundMaxima);
  return rounds ? roundsLine(title, rounds, scoreGame(key, progress)) : null;
}

/**
 * The whole day: the headline games with the daily score, then whatever else
 * was played. Games that were not played are left out.
 */
export function buildDayShareText({
  games,
  progress,
  roundMaxima,
  ...day
}: ShareDay & {
  games: ShareGame[];
  progress: DailyProgress;
  roundMaxima?: Partial<Record<GameKey, number[]>>;
}): string {
  const lines = (list: ShareGame[]) =>
    list
      .map((game) => dayLine(game, progress[game.key], roundMaxima?.[game.key]))
      .filter((entry): entry is string => entry !== null);
  const headline = games.filter((game) => isHeadlineGame(game.key));
  const headlineLines = lines(headline);
  const score = computeDailyScore(
    headline.map((game) => game.key),
    progress,
    roundMaxima,
  );
  return [
    heading(day),
    ...headlineLines,
    ...(headlineLines.length > 0
      ? [`Daily score ${formatDailyScore(score)}`]
      : []),
    ...lines(games.filter((game) => !isHeadlineGame(game.key))),
    ...footer(day),
  ].join("\n");
}

/** One finished Anidle, with its last guesses as rows of match colours. */
export function buildAnidleShareText(
  day: ShareDay,
  result: AnidleResult,
  evaluations: (AnidleGuessEvaluation | null)[] = [],
): string {
  const rows = evaluations.filter((entry): entry is AnidleGuessEvaluation =>
    Boolean(entry),
  );
  const hidden = Math.max(0, rows.length - MAX_GRID_ROWS);
  return [
    heading(day),
    anidleLine(result),
    ...(hidden > 0 ? [`(last ${MAX_GRID_ROWS} guesses)`] : []),
    ...rows.slice(hidden).map((entry) =>
      evaluationTones(entry)
        .map((tone) => SQUARE[tone])
        .join(""),
    ),
    ...footer(day),
  ].join("\n");
}

/** One finished round game. */
export function buildRoundsShareText(
  day: ShareDay,
  title: string,
  rounds: ShareRound[],
): string {
  const points = rounds.reduce((sum, round) => sum + (round.points ?? 0), 0);
  return [heading(day), roundsLine(title, rounds, points), ...footer(day)].join(
    "\n",
  );
}

/** Unlimited Anidle has no day, score or streak, so it only says how it went. */
export function buildPracticeShareText({
  outcome,
  attempts,
  maxAttempts,
}: AnidleResult): string {
  if (outcome === "gave-up")
    return `Unlimited Anidle: gave up after ${guessCount(attempts)}.`;
  if (outcome === "exhausted")
    return `Unlimited Anidle: ${attempts}/${maxAttempts ?? attempts} guesses, answer revealed.`;
  return `I solved an Unlimited Anidle puzzle in ${guessCount(attempts)}.`;
}

/** The account page's own numbers; null while there is nothing to tell. */
export function buildAccountShareText({
  streak,
  completionRate,
  siteUrl,
}: {
  streak: number;
  /** Share of started games that were finished, 0 to 1. */
  completionRate: number;
  siteUrl: string;
}): string | null {
  const percent = Math.round(completionRate * 100);
  if (streak <= 0 && percent <= 0) return null;
  return [
    "GuessSenpai",
    ...(streak > 0 ? [`🔥 ${streak} day streak`] : []),
    ...(percent > 0 ? [`${percent}% of games finished`] : []),
    siteLink(siteUrl),
  ].join("\n");
}
