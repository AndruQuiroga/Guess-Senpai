import { StrictMode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";

import {
  DailyAvailabilityProvider,
  useDailyAvailability,
  useRuntimeGamesDirectory,
} from "../useDailyAvailability";
import { buildRuntimeGamesDirectory } from "../../config/games";

function Status() {
  const availability = useDailyAvailability();
  return (
    <div>
      <span>{availability.status}</span>
      <span>
        {availability.guessTheOpeningEnabled
          ? "opening-ready"
          : "opening-disabled"}
      </span>
    </div>
  );
}

describe("daily availability", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports malformed response as an error under Strict Mode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) })),
    );
    render(
      <StrictMode>
        <DailyAvailabilityProvider>
          <Status />
        </DailyAvailabilityProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(screen.getByText("error")).toBeInTheDocument());
    expect(screen.getByText("opening-disabled")).toBeInTheDocument();
  });

  it("distinguishes a ready response with the optional mode disabled", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          guess_the_opening_enabled: false,
          date: "2026-10-12",
          puzzle_id: "daily:2026-10-12",
          rules_version: "1",
          reset_at: "2026-10-13T00:00:00Z",
          available_modes: ["anidle"],
        }),
      })),
    );
    render(
      <DailyAvailabilityProvider>
        <Status />
      </DailyAvailabilityProvider>,
    );
    await waitFor(() => expect(screen.getByText("ready")).toBeInTheDocument());
    expect(screen.getByText("opening-disabled")).toBeInTheDocument();
    const directory = buildRuntimeGamesDirectory({
      guessTheOpeningEnabled: false,
    });
    expect(directory.find((game) => game.slug === "anidle")?.playable).toBe(
      true,
    );
    expect(
      directory.find((game) => game.slug === "guess-the-opening")?.playable,
    ).toBe(false);
  });

  it("lists no games while unpublished, then picks up the set by itself", async () => {
    vi.useFakeTimers();
    const body = {
      published: false,
      guess_the_opening_enabled: false,
      date: "2026-10-12",
      puzzle_id: "daily:2026-10-12",
      rules_version: "4",
      reset_at: "2026-10-13T00:00:00Z",
      available_modes: [] as string[],
    };
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => body }));
    vi.stubGlobal("fetch", fetchMock);
    function Games() {
      const { daily, published } = useDailyAvailability();
      const games = useRuntimeGamesDirectory();
      return (
        <p>{`${String(published)} ${daily ? "daily" : "none"} ${games.length}`}</p>
      );
    }
    render(
      <DailyAvailabilityProvider>
        <Games />
      </DailyAvailabilityProvider>,
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("false none 0")).toBeInTheDocument();
    body.published = true;
    body.available_modes = ["anidle"];
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getByText("true daily 4")).toBeInTheDocument();
    // Once published there is nothing left to poll for.
    await act(() => vi.advanceTimersByTimeAsync(600_000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
