import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";

import { ResultCard, buildShareText } from "../anidle/ResultCard";
import { normalizeAnidleEvaluation } from "../../utils/normalizeAnidleEvaluation";

describe("ResultCard", () => {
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
    expect(buildShareText("solved", 3, 8)).toContain("today's Anidle");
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
    expect(buildShareText("solved", 3, 8, true)).not.toMatch(/today/i);
    expect(buildShareText("exhausted", 8, 8, true)).toContain(
      "Unlimited Anidle",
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
    expect(buildShareText("gave-up", 1, null)).toBe(
      "Today's Anidle: gave up after 1 guess. Try the same daily puzzle.",
    );
    expect(buildShareText("gave-up", 2, 20, true)).not.toMatch(/today/i);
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
