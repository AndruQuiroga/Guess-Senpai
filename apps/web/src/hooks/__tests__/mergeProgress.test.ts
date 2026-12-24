import { expect, it } from "vitest";

import { mergeProgress } from "../usePuzzleProgress";

const base = { completed: false, round: 1, guesses: ["a"] };
const history = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ guess: `g${i}` }));

it("keeps a clue bought in another tab when this tab's copy is stale", () => {
  const bought = { anidle: { ...base, anidleHints: ["genres"] } };
  expect(mergeProgress(bought, { anidle: base }, true)).toEqual(bought);
  const zoomed = {
    poster_zoomed: { ...base, rounds: [{ round: 1, guesses: [], hints: 1 }] },
  };
  const stale = {
    poster_zoomed: { ...base, rounds: [{ round: 1, guesses: [], hints: 0 }] },
  };
  expect(mergeProgress(zoomed, stale, true)).toEqual(zoomed);
});

it("keeps guesses made after an older, smaller budget ran out", () => {
  const old = {
    ...base,
    guesses: Array(8).fill("g"),
    anidleHistory: history(8),
    attemptLimit: 8,
  };
  const later = {
    ...base,
    guesses: Array(12).fill("g"),
    anidleHistory: history(12),
    attemptLimit: 20,
  };
  expect(mergeProgress({ anidle: old }, { anidle: later })).toEqual({
    anidle: later,
  });
  expect(mergeProgress({ anidle: later }, { anidle: old }, true)).toEqual({
    anidle: later,
  });
});
