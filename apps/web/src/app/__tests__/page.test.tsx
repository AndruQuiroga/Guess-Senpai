import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";

import HomePage from "../page";
import {
  buildRuntimeGamesDirectory,
  getPlayableGames,
} from "../../config/games";

const state = vi.hoisted(() => ({
  daily: null as null | Record<string, string>,
  published: true as boolean | null,
  error: false,
  opening: false,
  progress: {} as Record<string, unknown>,
  guestGames: null as null | Record<string, unknown>,
  accept: vi.fn(),
  decline: vi.fn(),
  signedIn: false,
  streak: { count: 0, lastCompleted: null, playedToday: false },
}));

vi.mock("../../hooks/useDailyAvailability", async () => {
  const config = await import("../../config/games");
  return {
    useDailyAvailability: () => ({
      daily: state.daily,
      published: state.published,
      error: state.error,
      refresh: vi.fn(),
    }),
    useRuntimeGamesDirectory: () =>
      config.getPlayableGames(
        config.buildRuntimeGamesDirectory({
          guessTheOpeningEnabled: state.opening,
        }),
      ),
  };
});
vi.mock("../../hooks/usePuzzleProgress", () => ({
  PuzzleProgressProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  usePuzzleProgress: () => ({
    progress: state.progress,
    guestGames: state.guestGames,
    acceptGuestGames: state.accept,
    declineGuestGames: state.decline,
  }),
}));
vi.mock("../../hooks/useAccount", () => ({
  useAccount: () => ({
    account: { authenticated: state.signedIn },
    loading: false,
    error: null,
  }),
  useAccountStreak: () => ({
    streak: state.streak,
    error: null,
  }),
}));
vi.mock("../../components/DailyRolloverNotice", () => ({
  DailyRolloverNotice: () => null,
}));
vi.mock("../../components/DailyNotReady", () => ({
  DailyNotReady: () => <p>Not ready</p>,
}));
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}));

const daily = {
  date: "2026-10-12",
  puzzle_id: "daily:2026-10-12",
  rules_version: "1",
};

describe("Today page", () => {
  beforeEach(() => {
    state.daily = daily;
    state.published = true;
    state.error = false;
    state.opening = false;
    state.progress = {};
    state.guestGames = null;
    state.signedIn = false;
    state.streak = { count: 0, lastCompleted: null, playedToday: false };
  });

  const linksIn = (name: string) =>
    within(screen.getByRole("list", { name })).getAllByRole("link");

  it("leads with the headline games and puts the rest under More puzzles", () => {
    render(<HomePage />);
    const lead = linksIn("Daily puzzles");
    const more = linksIn("More puzzles");
    expect(lead.map((link) => link.getAttribute("href"))).toEqual([
      "/games/anidle",
      "/games/poster-zoomed",
    ]);
    expect(more.map((link) => link.getAttribute("href"))).toEqual([
      "/games/character-silhouette",
      "/games/redacted-synopsis",
    ]);
    for (const link of [...lead, ...more]) {
      expect(link).toHaveTextContent("New");
      expect(link).not.toHaveTextContent("pts");
    }
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers to share once a headline game is finished", () => {
    const share = () => screen.queryByRole("button", { name: "Share today" });
    state.progress = {
      redacted_synopsis: { completed: true, round: 3, guesses: ["a"] },
    };
    const { rerender } = render(<HomePage />);
    expect(share()).toBeNull();
    state.progress = {
      anidle: { completed: false, gaveUp: true, round: 1, guesses: ["a"] },
    };
    rerender(<HomePage />);
    expect(share()).toBeInTheDocument();
  });

  it("drops the old hero copy and hidden modes", () => {
    render(<HomePage />);
    for (const text of [
      /TODAY ·/,
      /DAILY PUZZLE/,
      /ALSO IN TODAY/,
      /A little anime knowledge/,
      /Mystery Voice/,
      /Emoji Synopsis/,
      /Quote Quiz/,
      /Guess the Opening/,
    ]) {
      expect(screen.queryByText(text)).toBeNull();
    }
  });

  it("shows status from progress, including out of guesses", () => {
    state.progress = {
      anidle: { completed: true, round: 1, guesses: ["a"] },
      poster_zoomed: { completed: false, round: 1, guesses: ["a"] },
      redacted_synopsis: {
        completed: false,
        round: 1,
        guesses: ["a", "b"],
        anidleHistory: [{}, {}],
        attemptLimit: 2,
      },
    };
    render(<HomePage />);
    expect(screen.getByRole("link", { name: /^Anidle/ })).toHaveTextContent(
      "Solved",
    );
    expect(
      screen.getByRole("link", { name: /Poster Zoomed/ }),
    ).toHaveTextContent("In progress");
    expect(
      screen.getByRole("link", { name: /Redacted Synopsis/ }),
    ).toHaveTextContent("Out of guesses");
  });

  it("scores only the headline games and shows each game's own points", () => {
    state.progress = {
      anidle: {
        completed: true,
        round: 1,
        guesses: [],
        anidleHistory: [{}],
        attemptLimit: 8,
      },
      character_silhouette: {
        completed: false,
        round: 2,
        guesses: [],
        rounds: [{ round: 1, guesses: [], completed: true, points: 700 }],
      },
      redacted_synopsis: {
        completed: false,
        round: 1,
        guesses: [],
        gaveUp: true,
      },
    };
    render(<HomePage />);
    expect(
      screen.getByRole("link", { name: "Daily score 3,000 / 6,000" }),
    ).toHaveAttribute("href", "/how-to-play#daily-score");
    expect(screen.getByRole("link", { name: /^Anidle/ })).toHaveTextContent(
      "3,000 pts",
    );
    expect(
      screen.getByRole("link", { name: /Guess the Character/ }),
    ).toHaveTextContent("700 pts");
    expect(
      screen.getByRole("link", { name: /Redacted Synopsis/ }),
    ).toHaveTextContent("Gave up0 pts");
  });

  const finished = { anidle: { completed: true, round: 1, guesses: ["a"] } };

  it("shows the streak, with a nudge until today has a finished game", () => {
    state.signedIn = true;
    state.streak = { count: 3, lastCompleted: null, playedToday: false };
    const { rerender } = render(<HomePage />);
    expect(screen.getByText("3 day streak")).toBeInTheDocument();
    expect(screen.getByText(/keep it going/)).toBeInTheDocument();

    state.progress = finished;
    rerender(<HomePage />);
    expect(screen.queryByText(/keep it going/)).toBeNull();
    expect(screen.queryByText(/Sign in/)).toBeNull();
  });

  it("asks a guest to sign in for the streak once something is finished", () => {
    const { rerender } = render(<HomePage />);
    expect(screen.queryByText(/keep your streak/)).toBeNull();
    state.progress = finished;
    rerender(<HomePage />);
    const link = screen.getByRole("link", { name: "Sign in" });
    expect(link).toHaveAttribute("href", "/login");
    expect(link.parentElement).toHaveTextContent(
      "Sign in to keep your streak.",
    );
  });

  it("offers guest results from this device and passes on the answer", () => {
    state.signedIn = true;
    state.guestGames = finished;
    render(<HomePage />);
    const offer = screen.getByRole("region", {
      name: "Results from this device",
    });
    expect(offer).toHaveTextContent(
      "Add today's results from this device to your account?",
    );
    expect(offer).toHaveTextContent("Anidle");
    fireEvent.click(within(offer).getByRole("button", { name: "Add" }));
    expect(state.accept).toHaveBeenCalledTimes(1);
    fireEvent.click(within(offer).getByRole("button", { name: "No thanks" }));
    expect(state.decline).toHaveBeenCalledTimes(1);
  });

  it("links Unlimited Anidle below the tiles, outside the daily list and score", () => {
    render(<HomePage />);
    const link = screen.getByRole("link", { name: /Play Unlimited Anidle/ });
    expect(link).toHaveAttribute("href", "/games/anidle/unlimited");
    const daily = screen.getByRole("list", { name: "Daily puzzles" });
    expect(daily).not.toContainElement(link);
    expect(screen.getByText(/Want more?/)).toBeInTheDocument();
  });

  it("adds Guess the Opening only when today's availability enables it", () => {
    state.opening = true;
    render(<HomePage />);
    expect(
      screen.getByRole("link", { name: /Guess the Opening/ }),
    ).toHaveAttribute("href", "/games/guess-the-opening");
    expect(linksIn("More puzzles")).toHaveLength(3);
  });

  it("shows the not-ready screen, and no tiles, when today's set does not exist", () => {
    state.daily = null;
    state.published = false;
    render(<HomePage />);
    expect(screen.getByText("Not ready")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Daily puzzles" })).toBeNull();
  });

  it("keeps the loading and error/retry states", () => {
    state.daily = null;
    const { rerender } = render(<HomePage />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    state.error = true;
    rerender(<HomePage />);
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});

describe("game availability source of truth", () => {
  it("never lists unreleased modes and gates the opening on availability", () => {
    const off = getPlayableGames(
      buildRuntimeGamesDirectory({ guessTheOpeningEnabled: false }),
    ).map((game) => game.slug);
    expect(off).toEqual([
      "anidle",
      "poster-zoomed",
      "character-silhouette",
      "redacted-synopsis",
    ]);
    const on = getPlayableGames(
      buildRuntimeGamesDirectory({ guessTheOpeningEnabled: true }),
    ).map((game) => game.slug);
    expect(on).toContain("guess-the-opening");
    expect(on).not.toContain("mystery-voice");
  });
});
