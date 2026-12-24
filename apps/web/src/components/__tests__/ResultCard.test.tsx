import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";

import { ResultCard } from "../anidle/ResultCard";
import { ShareDayProvider } from "../share/ShareDay";
import { normalizeAnidleEvaluation } from "../../utils/normalizeAnidleEvaluation";

vi.mock("../../hooks/useAccount", () => ({
  useAccount: () => ({ account: { authenticated: true } }),
  useAccountStreak: () => ({
    streak: { count: 4, lastCompleted: null, playedToday: true },
  }),
}));

/** Presses Share where only the clipboard works, and returns what it copied. */
async function copiedText(): Promise<string> {
  const writeText = vi.fn(async (_text: string) => undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  fireEvent.click(screen.getByRole("button", { name: "Share result" }));
  await screen.findByText(/Copied/);
  return writeText.mock.calls[0][0];
}

describe("ResultCard", () => {
  afterEach(() => vi.unstubAllGlobals());

  const base = {
    outcome: "solved" as const,
    answer: "Mob Psycho 100",
    attempts: 3,
    maxAttempts: 8,
    evaluations: [],
  };

  it("keeps the daily link and share copy by default", () => {
    render(<ResultCard {...base} nextSlug="poster-zoomed" />);
    expect(screen.getByRole("link", { name: /Next puzzle/ })).toHaveAttribute(
      "href",
      "/games/poster-zoomed",
    );
    expect(screen.queryByRole("button", { name: /New puzzle/ })).toBeNull();
  });

  it("shares today with the streak, and a past day under its own date", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T12:00Z") });
    const { rerender } = render(
      <ShareDayProvider date="2026-12-24">
        <ResultCard {...base} />
      </ShareDayProvider>,
    );
    expect(await copiedText()).toBe(
      [
        "GuessSenpai · Dec 24",
        "Anidle 3/8 🟩",
        "🔥 4 day streak",
        `${window.location.origin}/`,
      ].join("\n"),
    );
    rerender(
      <ShareDayProvider date="2026-12-01">
        <ResultCard {...base} />
      </ShareDayProvider>,
    );
    expect(await copiedText()).toBe(
      [
        "GuessSenpai · Archive · Dec 1, 2026",
        "Anidle 3/8 🟩",
        `${window.location.origin}/archive/2026-12-01`,
      ].join("\n"),
    );
    vi.useRealTimers();
  });

  it("offers New puzzle instead of the daily link for practice", async () => {
    const onNewPuzzle = vi.fn();
    render(
      <ResultCard
        {...base}
        onNewPuzzle={onNewPuzzle}
        coverImage="https://img.example/cover.jpg"
      />,
    );
    expect(screen.queryByRole("link", { name: /Back to Today/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /New puzzle/ }));
    expect(onNewPuzzle).toHaveBeenCalledTimes(1);
    expect(document.querySelector("img")).toHaveAttribute(
      "src",
      "https://img.example/cover.jpg",
    );
    expect(await copiedText()).toBe(
      "I solved an Unlimited Anidle puzzle in 3 guesses.",
    );
  });

  it("words a give-up as its own result, with or without a guess limit", () => {
    const { rerender } = render(<ResultCard {...base} outcome="gave-up" />);
    expect(
      screen.getByText("Gave up after 3 guesses · Answer revealed"),
    ).toBeInTheDocument();
    expect(screen.getByText("Mob Psycho 100")).toBeInTheDocument();
    rerender(
      <ResultCard
        {...base}
        outcome="gave-up"
        attempts={1}
        maxAttempts={null}
      />,
    );
    expect(
      screen.getByText("Gave up after 1 guess · Answer revealed"),
    ).toBeInTheDocument();
  });
});

describe("normalizeAnidleEvaluation", () => {
  it("keeps episodes, format and cover when present and omits them otherwise", () => {
    const withExtras = normalizeAnidleEvaluation({
      title: "A",
      correct: false,
      episodes: { guess: 12, target: 24, status: "lower" },
      format: [{ value: "TV", status: "match" }],
      cover_image: "https://img.example/a.jpg",
    });
    expect(withExtras?.episodes).toMatchObject({ guess: 12, status: "lower" });
    expect(withExtras?.format).toEqual([{ value: "TV", status: "match" }]);
    expect(withExtras?.coverImage).toBe("https://img.example/a.jpg");

    const legacy = normalizeAnidleEvaluation({ title: "B", correct: false });
    expect(legacy).not.toHaveProperty("episodes");
    expect(legacy).not.toHaveProperty("format");
    expect(legacy).not.toHaveProperty("coverImage");
  });
});
