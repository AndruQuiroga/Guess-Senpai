import { render, screen, within } from "@testing-library/react";
import { vi } from "vitest";

import ArchiveDayPage from "../[date]/page";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("../../../hooks/usePuzzleProgress", () => ({
  PuzzleProgressProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  usePuzzleProgress: () => ({
    progress: { anidle: { completed: true, round: 1, guesses: ["a"] } },
  }),
}));
vi.mock("../../../hooks/useAccount", () => ({
  useAccount: () => ({ account: { authenticated: false } }),
  useAccountStreak: () => ({ streak: { count: 0, playedToday: false } }),
}));
vi.mock("next/image", () => ({ default: () => null }));

const date = "2026-10-01";
const day = {
  published: true,
  date,
  puzzle_id: `daily:${date}`,
  rules_version: "4",
  reset_at: "2026-10-02T00:00:00Z",
  available_modes: ["anidle", "poster_zoomed", "poster_modified"],
  guess_the_opening_enabled: false,
};
const respond = (status: number, body: unknown = {}) => {
  const mock = vi.fn(async (_url: string) => ({
    ok: status < 400,
    status,
    json: async () => body,
  }));
  vi.stubGlobal("fetch", mock);
  return mock;
};
const open = (value = date) =>
  ArchiveDayPage({ params: Promise.resolve({ date: value }) });

describe("archive day", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists that day's games from metadata only, linked to that day", async () => {
    const fetchMock = respond(200, day);
    render(await open());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(
      /\/puzzles\/availability\?d=2026-10-01$/,
    );
    const links = (name: string) =>
      within(screen.getByRole("list", { name })).getAllByRole("link");
    expect(
      links("Daily puzzles").map((link) => link.getAttribute("href")),
    ).toEqual([`/games/anidle?d=${date}`, `/games/poster-zoomed?d=${date}`]);
    expect(links("Daily puzzles")[0]).toHaveTextContent("Solved");
    expect(links("More puzzles")[0]).toHaveAttribute(
      "href",
      `/games/poster-modified?d=${date}`,
    );
    expect(
      screen.getByRole("button", { name: "Share this day" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/don't count for your streak/)).toBeInTheDocument();
  });

  it("is not found for a day without a set or a bad date", async () => {
    respond(404);
    await expect(open()).rejects.toThrow("not found");
    const fetchMock = respond(200, day);
    await expect(open("yesterday")).rejects.toThrow("not found");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends today's date to Today", async () => {
    respond(200, day);
    await expect(open(new Date().toISOString().slice(0, 10))).rejects.toThrow(
      "redirect /",
    );
  });

  it("offers a retry when the server fails or answers for another day", async () => {
    respond(503);
    const { unmount } = render(await open());
    expect(screen.getByRole("link", { name: "Try again" })).toBeInTheDocument();
    unmount();
    respond(200, { ...day, date: "2026-12-24" });
    render(await open());
    expect(screen.getByRole("link", { name: "Try again" })).toBeInTheDocument();
  });
});
