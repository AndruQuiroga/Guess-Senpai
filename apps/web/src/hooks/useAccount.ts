"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import type { StreakSnapshot } from "../types/streak";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";

export interface AccountState {
  authenticated: boolean;
  user?: {
    id: number;
    username?: string | null;
    avatar?: string | null;
  };
}

interface AccountSnapshot {
  account: AccountState;
  streak: StreakSnapshot;
  loading: boolean;
  error: string | null;
  streakError: string | null;
  resolved: boolean;
}

interface AccountResult {
  account: AccountState;
  streak: StreakSnapshot;
  error: string | null;
  streakError: string | null;
}

const defaultAccount: AccountState = { authenticated: false };
const defaultStreak: StreakSnapshot = {
  count: 0,
  lastCompleted: null,
  playedToday: false,
};

let snapshot: AccountSnapshot = {
  account: defaultAccount,
  streak: { ...defaultStreak },
  loading: true,
  error: null,
  streakError: null,
  resolved: false,
};

const listeners = new Set<() => void>();
let inflightRequest: Promise<AccountResult> | null = null;
let initialLoadRequested = false;
let requestVersion = 0;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): AccountSnapshot {
  return snapshot;
}

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function setSnapshot(update: Partial<AccountSnapshot>): void {
  snapshot = {
    ...snapshot,
    ...update,
  };
  emitChange();
}

async function fetchStreak(): Promise<StreakSnapshot> {
  const response = await fetch(`${API_BASE}/puzzles/streak`, {
    credentials: "include",
  });
  if (!response.ok) throw new Error("Streak unavailable");
  const data = (await response.json()) as {
    count?: number;
    last_completed?: string | null;
    played_today?: boolean;
  };
  return {
    count: typeof data.count === "number" ? data.count : 0,
    lastCompleted: data.last_completed ?? null,
    playedToday: data.played_today === true,
  };
}

/**
 * The server works out the streak from the progress it receives, so ask again
 * after a finished game has synced. A failure keeps the streak already shown.
 */
export async function refreshAccountStreak(userId: number): Promise<void> {
  const isCurrent = () =>
    snapshot.account.authenticated && snapshot.account.user?.id === userId;
  if (!isCurrent()) return;
  const version = requestVersion;
  try {
    const streak = await fetchStreak();
    if (isCurrent() && version === requestVersion)
      setSnapshot({ streak, streakError: null });
  } catch (error) {
    console.warn("Unable to refresh the streak", error);
  }
}

async function requestAccountData(): Promise<AccountResult> {
  try {
    const response = await fetch(`${API_BASE}/auth/anilist/me`, {
      credentials: "include",
    });

    if (!response.ok && response.status !== 401) {
      throw new Error("Account connection unavailable");
    }
    const data: AccountState =
      response.status === 401
        ? { authenticated: false }
        : await response.json();
    if (typeof data.authenticated !== "boolean")
      throw new Error("Invalid account response");

    let streak: StreakSnapshot = { ...defaultStreak };
    let streakError: string | null = null;
    if (data.authenticated) {
      try {
        streak = await fetchStreak();
      } catch {
        streakError = "Streak unavailable";
        if (data.user?.id === snapshot.account.user?.id)
          streak = snapshot.streak;
      }
    }

    return { account: data, streak, error: null, streakError };
  } catch (error) {
    console.warn("Unable to fetch account info", error);
    return {
      account: snapshot.account,
      streak: snapshot.streak,
      error: "Account connection unavailable",
      streakError: "Streak unavailable",
    };
  }
}

async function loadAccountSnapshot(force = false): Promise<AccountResult> {
  if (!force) {
    if (!snapshot.loading) {
      return {
        account: snapshot.account,
        streak: snapshot.streak,
        error: snapshot.error,
        streakError: snapshot.streakError,
      };
    }
    if (inflightRequest) {
      return inflightRequest;
    }
  }

  const version = ++requestVersion;
  setSnapshot({ loading: true });

  const request = requestAccountData().then((result) => {
    if (version === requestVersion)
      setSnapshot({
        account: result.account,
        streak: result.streak,
        loading: false,
        error: result.error,
        streakError: result.streakError,
        resolved: true,
      });
    return result;
  });

  inflightRequest = request;
  void request.finally(() => {
    if (inflightRequest === request) {
      inflightRequest = null;
    }
  });

  return request;
}

async function performLogout(): Promise<void> {
  ++requestVersion;
  try {
    const response = await fetch(`${API_BASE}/auth/anilist/logout`, {
      method: "POST",
      credentials: "include",
    });
    if (!response.ok) throw new Error("Logout failed");
    inflightRequest = null;
    setSnapshot({
      account: { authenticated: false },
      streak: { ...defaultStreak },
      loading: false,
      error: null,
      streakError: null,
    });
  } catch (error) {
    setSnapshot({ loading: false, error: "Couldn't sign out. Please retry." });
  }
}

export function useAccount() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    if (!initialLoadRequested) {
      initialLoadRequested = true;
      void loadAccountSnapshot(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    const result = await loadAccountSnapshot(true);
    return result;
  }, []);

  const logout = useCallback(async () => {
    await performLogout();
  }, []);

  return {
    ...state,
    streakCount:
      state.account.authenticated && !state.streakError
        ? state.streak.count
        : null,
    refresh,
    logout,
  };
}

export function useAccountStreak(): {
  streak: StreakSnapshot;
  loading: boolean;
  error: string | null;
} {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(
    () => ({
      streak: state.streak,
      loading: state.loading,
      error: state.streakError,
    }),
    [state.streak, state.loading, state.streakError],
  );
}
