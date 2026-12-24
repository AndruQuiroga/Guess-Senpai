import { render, screen } from "@testing-library/react";
import { vi } from "vitest";

import { ResultCard } from "../anidle/ResultCard";
import NextPuzzleButton from "../NextPuzzleButton";

const query = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(query.value),
}));

const href = () => screen.getByRole("link").getAttribute("href");

describe("NextPuzzleButton", () => {
  afterEach(() => {
    query.value = "";
  });

  it("goes to the next game, then back to Today", () => {
    const { rerender } = render(<NextPuzzleButton nextSlug="anidle" />);
    expect(href()).toBe("/games/anidle");
    rerender(<NextPuzzleButton />);
    expect(href()).toBe("/");
    expect(screen.getByRole("link")).toHaveTextContent("Back to Today");
  });

  it("stays in the same archive day", () => {
    query.value = "d=2026-10-01";
    const { rerender } = render(<NextPuzzleButton nextSlug="anidle" />);
    expect(href()).toBe("/games/anidle?d=2026-10-01");
    rerender(<NextPuzzleButton />);
    expect(href()).toBe("/archive/2026-10-01");
  });

  it("keeps the archive day after Anidle too", () => {
    query.value = "d=2026-10-01";
    render(
      <ResultCard
        outcome="solved"
        answer="A"
        attempts={1}
        maxAttempts={20}
        evaluations={[]}
        nextSlug="poster-zoomed"
      />,
    );
    expect(href()).toBe("/games/poster-zoomed?d=2026-10-01");
  });
});
