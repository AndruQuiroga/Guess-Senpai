import { act, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode } from "react";
import { vi } from "vitest";
import {
  PuzzleProgressProvider,
  usePuzzleProgress,
} from "../usePuzzleProgress";

const auth = vi.hoisted(() => ({
  account: {
    authenticated: false,
    user: undefined as { id: number } | undefined,
  },
  loading: false,
}));
const refreshStreak = vi.hoisted(() => vi.fn());
vi.mock("../useAccount", () => ({
  useAccount: () => auth,
  refreshAccountStreak: refreshStreak,
}));
const day = "2026-10-12";
const puzzleId = `daily:${day}`;
const key = `guesssenpai-progress:${day}:${puzzleId}:v1`;
const saved = {
  anidle: { completed: false, round: 1, guesses: ["First guess"] },
};
function wrapper({ children }: { children: ReactNode }) {
  return (
    <PuzzleProgressProvider date={day} puzzleId={puzzleId} rulesVersion="1">
      {children}
    </PuzzleProgressProvider>
  );
}
beforeEach(() => {
  localStorage.clear();
  document.cookie = "guesssenpai-progress=; path=/; max-age=0";
  auth.account = { authenticated: false, user: undefined };
  refreshStreak.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("preserves guest progress across reload without reading or writing account progress", async () => {
  localStorage.setItem(key, JSON.stringify({ progress: saved }));
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const first = renderHook(() => usePuzzleProgress(day), { wrapper });
  await waitFor(() =>
    expect(first.result.current.progress.anidle?.guesses).toEqual([
      "First guess",
    ]),
  );
  first.unmount();
  const second = renderHook(() => usePuzzleProgress(day), { wrapper });
  await act(async () => {
    await second.result.current.refresh();
  });
  expect(second.result.current.progress.anidle?.guesses).toEqual([
    "First guess",
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

it("does not replace a local completed game with an empty server response", async () => {
  auth.account = { authenticated: true, user: { id: 7 } };
  localStorage.setItem(
    `${key}:user:7`,
    JSON.stringify({
      progress: { anidle: { ...saved.anidle, completed: true } },
    }),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        date: day,
        puzzle_id: puzzleId,
        rules_version: "1",
        account_user_id: 7,
        progress: {},
      }),
    })),
  );
  const hook = renderHook(() => usePuzzleProgress(day), { wrapper });
  await waitFor(() =>
    expect(hook.result.current.progress.anidle?.completed).toBe(true),
  );
  await act(async () => {
    await hook.result.current.refresh();
  });
  expect(hook.result.current.progress.anidle?.completed).toBe(true);
});

it("ignores a delayed server response from the previous account", async () => {
  auth.account = { authenticated: true, user: { id: 7 } };
  localStorage.setItem(`${key}:user:7`, JSON.stringify({ progress: saved }));
  let resolve!: (value: unknown) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    ),
  );
  const hook = renderHook(() => usePuzzleProgress(day), { wrapper });
  await waitFor(() =>
    expect(hook.result.current.progress.anidle).toBeDefined(),
  );
  auth.account = { authenticated: false, user: undefined };
  hook.rerender();
  await act(async () => {
    resolve({
      ok: true,
      json: async () => ({
        date: day,
        puzzle_id: puzzleId,
        rules_version: "1",
        account_user_id: 7,
        progress: saved,
      }),
    });
  });
  expect(hook.result.current.progress).toEqual({});
  expect(localStorage.getItem(key)).toBeNull();
});

it("preserves guesses made while account hydration is in flight", async () => {
  auth.account = { authenticated: true, user: { id: 7 } };
  let resolve!: (value: unknown) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    ),
  );
  const hook = renderHook(() => usePuzzleProgress(day), { wrapper });
  act(() => hook.result.current.recordGame("anidle", saved.anidle));
  await act(async () => {
    resolve({
      ok: true,
      json: async () => ({
        date: day,
        puzzle_id: puzzleId,
        rules_version: "1",
        account_user_id: 7,
        progress: {},
      }),
    });
  });
  expect(hook.result.current.progress.anidle?.guesses).toEqual(["First guess"]);
});

it("keeps date-only legacy progress separate from a shared puzzle", async () => {
  const legacyKey = `guesssenpai-progress:${day}`;
  localStorage.setItem(legacyKey, JSON.stringify({ progress: saved }));
  vi.stubGlobal("fetch", vi.fn());
  const hook = renderHook(() => usePuzzleProgress(day), { wrapper });
  expect(hook.result.current.progress).toEqual({});
  expect(localStorage.getItem(legacyKey)).not.toBeNull();
});

const userKey = `${key}:user:7`;
const finishedGame = { completed: true, round: 1, guesses: ["Answer"] };
const stored = (storageKey: string) =>
  JSON.parse(localStorage.getItem(storageKey) ?? "null")?.progress ?? null;

/** Signs in and serves `remote` as the account's saved progress. */
function signIn(remote: Record<string, unknown> = {}) {
  auth.account = { authenticated: true, user: { id: 7 } };
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
    ok: true,
    json: async () => ({
      date: day,
      puzzle_id: puzzleId,
      rules_version: "1",
      account_user_id: 7,
      progress: remote,
    }),
  }));
  vi.stubGlobal("fetch", fetchMock);
  const puts = () =>
    fetchMock.mock.calls
      .filter(([, init]) => init?.method === "PUT")
      .map(([, init]) => ({
        init: init!,
        body: JSON.parse(init!.body as string),
      }));
  return { fetchMock, puts };
}
const settle = () => act(async () => {});

it("sends pending progress with keepalive when the page is hidden", async () => {
  const { puts } = signIn();
  const hook = renderHook(() => usePuzzleProgress(day), { wrapper });
  await settle();
  act(() => hook.result.current.recordGame("anidle", saved.anidle));
  expect(puts()).toHaveLength(0);
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("hidden");
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  act(() => void window.dispatchEvent(new Event("pagehide")));
  visibility.mockRestore();
  expect(puts()).toHaveLength(1);
  expect(puts()[0].init.keepalive).toBe(true);
  expect(puts()[0].body).toMatchObject({
    account_user_id: 7,
    progress: { anidle: { guesses: ["First guess"] } },
  });
  await settle();
  expect(refreshStreak).not.toHaveBeenCalled();
});

it("syncs a finished game at once and then refreshes the streak", async () => {
  const { puts } = signIn();
  const hook = renderHook(() => usePuzzleProgress(day), { wrapper });
  await settle();
  act(() => hook.result.current.recordGame("anidle", finishedGame));
  expect(puts()).toHaveLength(1);
  await settle();
  expect(refreshStreak).toHaveBeenCalledTimes(1);
  expect(refreshStreak).toHaveBeenCalledWith(7);
});

it("keeps what another tab saved since this one loaded", async () => {
  const hook = renderHook(() => usePuzzleProgress(day), { wrapper });
  localStorage.setItem(
    key,
    JSON.stringify({ progress: { poster_zoomed: finishedGame } }),
  );
  act(() => hook.result.current.recordGame("anidle", saved.anidle));
  expect(Object.keys(stored(key)).sort()).toEqual(["anidle", "poster_zoomed"]);
  expect(hook.result.current.progress.poster_zoomed?.completed).toBe(true);
});

it("moves the old progress cookie into localStorage and expires it", () => {
  const otherDay = "2026-10-11:daily:2026-10-11:v1";
  document.cookie = `guesssenpai-progress=${encodeURIComponent(
    JSON.stringify({
      [`${day}:${puzzleId}:v1`]: { progress: saved },
      [otherDay]: { progress: { anidle: finishedGame } },
    }),
  )}; path=/`;
  const hook = renderHook(() => usePuzzleProgress(day), { wrapper });
  expect(hook.result.current.progress.anidle?.guesses).toEqual(["First guess"]);
  expect(stored(`guesssenpai-progress:${otherDay}`).anidle.completed).toBe(
    true,
  );
  act(() => hook.result.current.recordGame("anidle", finishedGame));
  expect(document.cookie).not.toContain("guesssenpai-progress");
});

describe("guest results after signing in", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(`${day}T12:00:00Z`), toFake: ["Date"] });
    localStorage.setItem(
      key,
      JSON.stringify({
        progress: { anidle: finishedGame, poster_zoomed: finishedGame },
      }),
    );
  });
  const lost = { ...finishedGame, completed: false, gaveUp: true };

  it("offers only what the account has not finished, and adds it on request", async () => {
    const { puts } = signIn({ poster_zoomed: lost });
    const hook = renderHook(() => usePuzzleProgress(day), { wrapper });
    await settle();
    // Never silent: nothing moves until the player answers.
    expect(Object.keys(hook.result.current.guestGames ?? {})).toEqual([
      "anidle",
    ]);
    expect(hook.result.current.progress.anidle).toBeUndefined();
    expect(puts()).toHaveLength(0);

    act(() => hook.result.current.acceptGuestGames());
    expect(puts()).toHaveLength(1);
    expect(puts()[0].body.progress.anidle.completed).toBe(true);
    expect(puts()[0].body.progress.poster_zoomed.completed).toBe(false);
    expect(hook.result.current.guestGames).toBeNull();
    expect(stored(userKey).anidle.completed).toBe(true);
    expect(localStorage.getItem(key)).toBeNull();
    await settle();
    expect(refreshStreak).toHaveBeenCalledWith(7);
  });

  it("does not ask again after No thanks", async () => {
    const { puts } = signIn();
    const first = renderHook(() => usePuzzleProgress(day), { wrapper });
    await settle();
    act(() => first.result.current.declineGuestGames());
    expect(first.result.current.guestGames).toBeNull();
    first.unmount();
    const second = renderHook(() => usePuzzleProgress(day), { wrapper });
    await settle();
    expect(second.result.current.guestGames).toBeNull();
    expect(second.result.current.progress).toEqual({});
    expect(puts()).toHaveLength(0);
  });

  it("never offers a past day's results", async () => {
    vi.setSystemTime(new Date("2026-10-13T00:01:00Z"));
    signIn();
    const hook = renderHook(() => usePuzzleProgress(day), { wrapper });
    await settle();
    expect(hook.result.current.guestGames).toBeNull();
  });
});
