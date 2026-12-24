import type { AnidleGuessEvaluation } from "../../types/anidle";
import type { GameProgress, GameRoundProgress } from "../../types/progress";
import {
  buildAccountShareText,
  buildAnidleShareText,
  buildDayShareText,
  buildPracticeShareText,
  buildRoundsShareText,
  MAX_GRID_ROWS,
} from "../share";

const SECRET = "Secret Title";
const today = {
  date: "2026-12-24",
  archive: false,
  streak: 3,
  siteUrl: "https://site",
};
const pastDay = { ...today, date: "2026-10-01", archive: true };
const games = [
  { key: "character_silhouette" as const, title: "Guess the Character" },
  { key: "anidle" as const, title: "Anidle" },
  { key: "poster_zoomed" as const, title: "Poster Zoomed" },
];

const evaluation = (correct: boolean): AnidleGuessEvaluation => {
  const scalar = {
    guess: 1,
    target: correct ? 1 : 90,
    status: correct ? ("match" as const) : ("lower" as const),
  };
  const list = [
    { value: SECRET, status: correct ? ("match" as const) : ("miss" as const) },
  ];
  return {
    title: SECRET,
    correct,
    year: scalar,
    averageScore: scalar,
    popularity: scalar,
    episodes: scalar,
    genres: list,
    tags: list,
    studios: list,
    source: list,
    format: list,
    coverImage: "https://img.anili.st/secret.jpg",
  };
};

const anidle = (
  guesses: number,
  extra: Partial<GameProgress> = {},
): GameProgress => ({
  completed: false,
  round: 1,
  guesses: Array(guesses).fill(SECRET),
  anidleHistory: Array(guesses).fill({ guess: SECRET }),
  attemptLimit: 20,
  ...extra,
});

/** `null` is a round that has not been played. */
const rounds = (
  points: (number | null)[],
  max: number | undefined = 1000,
): GameProgress => ({
  completed: points.every((value) => value !== null),
  round: 1,
  guesses: [SECRET],
  maxPoints: 3000,
  rounds: points.map((value, index): GameRoundProgress => ({
    round: index + 1,
    guesses: [SECRET],
    resolvedTitle: SECRET,
    completed: value !== null,
    ...(value === null
      ? {}
      : { points: value, result: { points: value, max, lines: [] } }),
  })),
});

const day = (
  progress: Parameters<typeof buildDayShareText>[0]["progress"],
  on: typeof today = today,
) => buildDayShareText({ ...on, games, progress });

describe("whole-day share text", () => {
  it("lists the results, the daily score, the streak and the site", () => {
    expect(
      day({
        anidle: anidle(7, { completed: true }),
        poster_zoomed: rounds([1000, 850, 0]),
      }),
    ).toBe(
      [
        "GuessSenpai · Dec 24",
        "Anidle 7/20 🟩",
        "Poster Zoomed 🟩🟨⬛ 1,850",
        "Daily score 3,950 / 6,000",
        "🔥 3 day streak",
        "https://site/",
      ].join("\n"),
    );
  });

  it("names a past day, links to it and leaves the streak out", () => {
    expect(day({ anidle: anidle(1, { completed: true }) }, pastDay)).toBe(
      [
        "GuessSenpai · Archive · Oct 1, 2026",
        "Anidle 1/20 🟩",
        "Daily score 3,000 / 6,000",
        "https://site/archive/2026-10-01",
      ].join("\n"),
    );
  });

  it("puts other games after the daily score, which they don't change", () => {
    const lines = day({
      anidle: anidle(1, { completed: true }),
      character_silhouette: rounds([1000, 1000, 500]),
    }).split("\n");
    expect(lines.slice(1, 4)).toEqual([
      "Anidle 1/20 🟩",
      "Daily score 3,000 / 6,000",
      "Guess the Character 🟩🟩🟨 2,500",
    ]);
  });

  it("never lets a game without points look like a win", () => {
    const text = day({
      anidle: anidle(20),
      poster_zoomed: rounds([0, 0, 0]),
    });
    expect(text).toContain("Anidle X/20 ⬛");
    expect(text).toContain("Poster Zoomed ⬛⬛⬛ 0");
    expect(text).toContain("Daily score 0 / 6,000");
    expect(text).not.toMatch(/🟩|🟨/);
  });

  it("says when Anidle was given up", () => {
    const text = day({ anidle: anidle(1, { gaveUp: true }) });
    expect(text).toContain("Anidle: gave up after 1 guess ⬛");
    expect(text).not.toContain("🟩");
  });

  it("leaves out games not played and shows rounds still to play", () => {
    const text = day({
      anidle: anidle(3),
      poster_zoomed: rounds([800, null, null], 800),
    });
    expect(text).not.toContain("Anidle");
    expect(text).toContain("Poster Zoomed 🟩⬜⬜ 800");
    expect(day({})).not.toContain("Daily score");
  });

  it("shares a total without squares for games saved before round points", () => {
    expect(
      day({ poster_zoomed: { completed: true, round: 1, guesses: ["a"] } }),
    ).toContain("Poster Zoomed 3,000");
  });

  it("words a win without a guess limit", () => {
    expect(
      day({ anidle: anidle(2, { completed: true, attemptLimit: undefined }) }),
    ).toContain("Anidle: solved in 2 guesses 🟩");
  });

  it("leaves out an unknown or empty streak", () => {
    const progress = { anidle: anidle(1, { completed: true }) };
    for (const streak of [null, 0])
      expect(day(progress, { ...today, streak })).not.toContain("streak");
  });

  it("never contains a title, link or image from the puzzle", () => {
    const text = day({
      anidle: anidle(7, {
        completed: true,
        anidleHistory: [{ guess: SECRET, evaluation: evaluation(true) }],
      }),
      poster_zoomed: rounds([1000, 850, 0]),
    });
    expect(text).not.toMatch(/Secret|anili/i);
  });
});

describe("one-game share text", () => {
  it("draws an Anidle's guesses as rows of match colours", () => {
    const text = buildAnidleShareText(
      today,
      { outcome: "solved", attempts: 2, maxAttempts: 20 },
      [evaluation(false), evaluation(true)],
    );
    expect(text).toBe(
      [
        "GuessSenpai · Dec 24",
        "Anidle 2/20 🟩",
        "⬛⬛⬛⬛⬛⬛⬛⬛⬛",
        "🟩🟩🟩🟩🟩🟩🟩🟩🟩",
        "🔥 3 day streak",
        "https://site/",
      ].join("\n"),
    );
  });

  it("keeps the grid short and says that it did", () => {
    const text = buildAnidleShareText(
      today,
      { outcome: "exhausted", attempts: 20, maxAttempts: 20 },
      [evaluation(true), ...Array(19).fill(evaluation(false))],
    );
    expect(text).toContain("Anidle X/20 ⬛\n(last 6 guesses)\n");
    expect(text.split("\n").filter((row) => /^⬛+$/.test(row))).toHaveLength(
      MAX_GRID_ROWS,
    );
    expect(text).not.toContain("🟩");
  });

  it("shares a round game, today or from the archive", () => {
    const result = [
      { points: 1400, max: 1400 },
      { points: 1000, max: 1400 },
      { points: 0, max: 1200 },
    ];
    expect(buildRoundsShareText(today, "Guess the Opening", result)).toBe(
      [
        "GuessSenpai · Dec 24",
        "Guess the Opening 🟩🟨⬛ 2,400",
        "🔥 3 day streak",
        "https://site/",
      ].join("\n"),
    );
    expect(
      buildRoundsShareText(pastDay, "Guess the Opening", result),
    ).toContain("https://site/archive/2026-10-01");
  });
});

describe("other share texts", () => {
  it("keeps practice apart from the daily", () => {
    const result = { attempts: 5, maxAttempts: 20 };
    expect(buildPracticeShareText({ ...result, outcome: "solved" })).toBe(
      "I solved an Unlimited Anidle puzzle in 5 guesses.",
    );
    expect(buildPracticeShareText({ ...result, outcome: "gave-up" })).toBe(
      "Unlimited Anidle: gave up after 5 guesses.",
    );
    expect(
      buildPracticeShareText({
        attempts: 20,
        maxAttempts: 20,
        outcome: "exhausted",
      }),
    ).toBe("Unlimited Anidle: 20/20 guesses, answer revealed.");
  });

  it("shares account numbers only when there are any", () => {
    const siteUrl = "https://site/";
    expect(
      buildAccountShareText({ streak: 3, completionRate: 0.667, siteUrl }),
    ).toBe(
      "GuessSenpai\n🔥 3 day streak\n67% of games finished\nhttps://site/",
    );
    expect(
      buildAccountShareText({ streak: 0, completionRate: 0, siteUrl }),
    ).toBeNull();
  });
});
