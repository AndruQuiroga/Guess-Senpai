"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";

export interface TitleSuggestion {
  id: number;
  title: string;
}

export type SuggestionSource = "titles" | "characters";

interface Options {
  /** Which index to search: anime titles (default) or character names. */
  source?: SuggestionSource;
  debounceMs?: number;
  limit?: number;
  minLength?: number;
}

interface TitleSuggestionResponse {
  results?: TitleSuggestion[];
}

interface SettledSearch {
  key: string | null;
  suggestions: TitleSuggestion[];
  error: string | null;
}

const NO_SUGGESTIONS: TitleSuggestion[] = [];
const NOT_SEARCHED: SettledSearch = {
  key: null,
  suggestions: NO_SUGGESTIONS,
  error: null,
};

/*
 * Session-wide cache of search results, shared by every guess field. Titles
 * rarely change, so repeat queries (backspacing, retyping, other games) never
 * hit the network twice. Oldest entries are evicted past the cap.
 */
const CACHE_LIMIT = 300;
const suggestionCache = new Map<string, TitleSuggestion[]>();

function cacheKey(
  query: string,
  limit: number,
  source: SuggestionSource = "titles",
): string {
  return `${source}:${limit}:${query.toLowerCase().replace(/\s+/g, " ")}`;
}

function rememberSuggestions(key: string, results: TitleSuggestion[]): void {
  suggestionCache.delete(key);
  suggestionCache.set(key, results);
  if (suggestionCache.size > CACHE_LIMIT) {
    const oldest = suggestionCache.keys().next().value;
    if (oldest !== undefined) suggestionCache.delete(oldest);
  }
}

/** Test hook: forget cached suggestions. */
export function clearTitleSuggestionCache(): void {
  suggestionCache.clear();
}

export function useTitleSuggestions(
  query: string,
  {
    source = "titles",
    debounceMs = 300,
    limit = 8,
    minLength = 2,
  }: Options = {},
) {
  const normalizedQuery = useMemo(() => query.trim(), [query]);
  const key = cacheKey(normalizedQuery, limit, source);
  const searchable = normalizedQuery.length >= minLength;

  /** The last answer, and the query it belongs to. */
  const [settled, setSettled] = useState<SettledSearch>(NOT_SEARCHED);
  const [loading, setLoading] = useState(false);
  const [searchRequest, setSearchRequest] = useState(0);
  const handledRequestRef = useRef(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    const cached = searchable ? suggestionCache.get(key) : undefined;
    if (cached || !searchable) {
      // Cache hits skip the debounce entirely.
      handledRequestRef.current = searchRequest;
      setLoading(false);
      setSettled({ key, suggestions: cached ?? NO_SUGGESTIONS, error: null });
      return;
    }

    const controller = new AbortController();
    const search = () => {
      inFlightRef.current = true;
      setLoading(true);
      // A retry of a failed search is unanswered again until it returns.
      setSettled((previous) =>
        previous.key === key ? NOT_SEARCHED : previous,
      );

      const searchParams = new URLSearchParams({
        q: normalizedQuery,
        limit: String(limit),
      });

      fetch(`${API_BASE}/puzzles/search-${source}?${searchParams.toString()}`, {
        credentials: "include",
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) {
            throw new Error(`Request failed with status ${response.status}`);
          }
          const payload = (await response.json()) as TitleSuggestionResponse;
          const results = Array.isArray(payload.results) ? payload.results : [];
          rememberSuggestions(key, results);
          if (controller.signal.aborted) return;
          inFlightRef.current = false;
          setLoading(false);
          setSettled({ key, suggestions: results, error: null });
        })
        .catch((reason) => {
          if (controller.signal.aborted) return;
          console.warn("Failed to fetch title suggestions", reason);
          inFlightRef.current = false;
          setLoading(false);
          setSettled({
            key,
            suggestions: NO_SUGGESTIONS,
            error: reason instanceof Error ? reason.message : "Unknown error",
          });
        });
    };

    // An explicit request (Enter, or the submit button) skips the debounce.
    const requested = handledRequestRef.current !== searchRequest;
    handledRequestRef.current = searchRequest;
    const handle = window.setTimeout(search, requested ? 0 : debounceMs);

    return () => {
      window.clearTimeout(handle);
      controller.abort();
      inFlightRef.current = false;
      setLoading(false);
    };
  }, [
    debounceMs,
    key,
    limit,
    normalizedQuery,
    searchable,
    searchRequest,
    source,
  ]);

  /** Search (or retry) the current text at once instead of waiting. */
  const searchNow = useCallback(() => {
    if (!inFlightRef.current) setSearchRequest((count) => count + 1);
  }, []);

  const answered = settled.key === key;
  return {
    /** May still belong to the previous text while `pending`. */
    suggestions: settled.suggestions,
    loading,
    error: answered ? settled.error : null,
    /** The current text has not been answered yet: typing, or on its way. */
    pending: searchable && !answered,
    searchNow,
  };
}
