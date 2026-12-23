"use client";

import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  buildRuntimeGamesDirectory,
  getPlayableGames,
  type GameDirectoryEntry,
} from "../config/games";
const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";

/** How often to look again while today's set does not exist. */
const UNPUBLISHED_RECHECK_MS = 60_000;

declare global {
  interface Window {
    plausible?: (eventName: string, options?: Record<string, unknown>) => void;
  }
}

function logDailyAvailabilityError() {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(new CustomEvent("daily-availability-error"));
  window.plausible?.("daily-availability-error");
}

interface DailyAvailabilityState {
  guessTheOpeningEnabled: boolean;
  status: "pending" | "ready" | "error";
  /** False once the server says today's set does not exist; null until known. */
  published: boolean | null;
  /** Today's identity and modes; null until known or while unpublished. */
  daily: {
    date: string;
    puzzle_id: string;
    rules_version: string;
    reset_at: string;
    available_modes: string[];
    round_max_points?: Record<string, number[]>;
  } | null;
}

interface DailyAvailabilityContextValue extends DailyAvailabilityState {
  loading: boolean;
  error: boolean;
  refresh: () => Promise<void>;
}

const DailyAvailabilityContext =
  createContext<DailyAvailabilityContextValue | null>(null);

export function DailyAvailabilityProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [state, setState] = useState<DailyAvailabilityState>({
    guessTheOpeningEnabled: false,
    status: "pending",
    published: null,
    daily: null,
  });
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchAvailability = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setState((prev) => ({ ...prev, status: "pending" }));

    try {
      const response = await fetch(`${API_BASE}/puzzles/availability`, {
        credentials: "include",
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`);
      }

      const payload: unknown = await response.json();
      if (
        !payload ||
        typeof payload !== "object" ||
        typeof (payload as { guess_the_opening_enabled?: unknown })
          .guess_the_opening_enabled !== "boolean"
      ) {
        throw new Error("Malformed daily availability response");
      }

      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }

      if ((payload as { published?: unknown }).published === false) {
        setState({
          guessTheOpeningEnabled: false,
          status: "ready",
          published: false,
          daily: null,
        });
        return;
      }

      const daily = payload as NonNullable<DailyAvailabilityState["daily"]>;
      if (
        typeof daily.date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(daily.date) ||
        typeof daily.puzzle_id !== "string" ||
        typeof daily.rules_version !== "string" ||
        !Number.isFinite(Date.parse(daily.reset_at)) ||
        !Array.isArray(daily.available_modes)
      ) {
        throw new Error("Malformed daily identity response");
      }

      setState({
        guessTheOpeningEnabled: Boolean(
          (payload as { guess_the_opening_enabled: boolean })
            .guess_the_opening_enabled,
        ),
        status: "ready",
        published: true,
        daily,
      });
    } catch (error) {
      console.warn("Failed to load daily availability", error);
      logDailyAvailabilityError();
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }
      setState((prev) => ({
        ...prev,
        status: "error",
      }));
    }
  }, []);

  useEffect(() => {
    void fetchAvailability();
  }, [fetchAvailability]);

  // Another page or visitor may publish the set, so keep looking until it exists.
  const unpublished = state.published === false;
  useEffect(() => {
    if (!unpublished) return;
    const recheck = () => {
      if (!document.hidden) void fetchAvailability();
    };
    const timer = window.setInterval(recheck, UNPUBLISHED_RECHECK_MS);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [unpublished, fetchAvailability]);

  const value = useMemo<DailyAvailabilityContextValue>(
    () => ({
      ...state,
      loading: state.status === "pending",
      error: state.status === "error",
      refresh: fetchAvailability,
    }),
    [state, fetchAvailability],
  );

  return (
    <DailyAvailabilityContext.Provider value={value}>
      {children}
    </DailyAvailabilityContext.Provider>
  );
}

export function useDailyAvailability(): DailyAvailabilityContextValue {
  const context = useContext(DailyAvailabilityContext);
  if (!context) {
    throw new Error(
      "useDailyAvailability must be used within a DailyAvailabilityProvider",
    );
  }
  return context;
}

/**
 * User-facing game list: only modes that are playable right now. Unreleased
 * modes never appear, and the optional opening mode appears only when today's
 * availability enables it (hidden while availability is pending or failed).
 * Empty when today's set does not exist, because nothing is playable.
 */
export function useRuntimeGamesDirectory(): GameDirectoryEntry[] {
  const { guessTheOpeningEnabled, published, daily } = useDailyAvailability();
  return useMemo(
    () =>
      published === false
        ? []
        : getPlayableGames(
            buildRuntimeGamesDirectory({
              guessTheOpeningEnabled,
              posterModifiedEnabled:
                daily?.available_modes.includes("poster_modified") ?? false,
            }),
          ),
    [guessTheOpeningEnabled, published, daily],
  );
}
