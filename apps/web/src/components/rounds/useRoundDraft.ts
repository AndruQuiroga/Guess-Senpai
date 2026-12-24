"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * What is typed but not sent yet. Kept on this device only: a draft is never
 * progress, so it is not synced and does not count as having played.
 */
const STORAGE_KEY = "guesssenpai-drafts";
const MAX_DRAFTS = 30;

type StoredDrafts = Record<string, { savedAt: number; value: unknown }>;

function readDrafts(): StoredDrafts {
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? "{}",
    );
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as StoredDrafts)
      : {};
  } catch {
    return {};
  }
}

function writeDraft(key: string, value?: unknown): void {
  try {
    const { [key]: _old, ...others } = readDrafts();
    const drafts = Object.entries(others)
      .sort(([, a], [, b]) => (b?.savedAt ?? 0) - (a?.savedAt ?? 0))
      .slice(0, MAX_DRAFTS - 1);
    if (value !== undefined) {
      drafts.unshift([key, { savedAt: Date.now(), value }]);
    }
    if (drafts.length > 0) {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(Object.fromEntries(drafts)),
      );
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Storage full or blocked: the draft just won't survive a reload.
  }
}

/** Copies the blank draft's shape, taking only text the stored one has. */
function restore<T>(blank: T, stored: unknown): T {
  if (typeof blank === "string") {
    return (typeof stored === "string" ? stored : blank) as T;
  }
  if (Array.isArray(blank)) {
    const list = Array.isArray(stored) ? stored : [];
    return blank.map((item, index) => restore(item, list[index])) as T;
  }
  const record = (stored && typeof stored === "object" ? stored : {}) as Record<
    string,
    unknown
  >;
  return Object.fromEntries(
    Object.entries(blank as Record<string, unknown>).map(([name, value]) => [
      name,
      restore(value, record[name]),
    ]),
  ) as T;
}

/**
 * State for one round's fields that survives a reload. `blank` is made of
 * strings, objects and arrays. Remount (React key) when `key` changes.
 */
export function useRoundDraft<T>(key: string, blank: T) {
  const [draft, setDraft] = useState(blank);
  const draftRef = useRef(draft);

  useEffect(() => {
    const stored = readDrafts()[key]?.value;
    if (stored === undefined) return;
    draftRef.current = restore(draftRef.current, stored);
    setDraft(draftRef.current);
  }, [key]);

  const update = useCallback(
    (change: (draft: T) => T) => {
      draftRef.current = change(draftRef.current);
      setDraft(draftRef.current);
      writeDraft(key, draftRef.current);
    },
    [key],
  );

  /** Forget the saved copy, once the round is submitted. */
  const clear = useCallback(() => writeDraft(key), [key]);

  return { draft, update, clear };
}
