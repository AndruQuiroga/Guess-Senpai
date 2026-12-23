"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { UNLIMITED_ANIDLE_HREF } from "../config/games";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
const DEFAULT_RETRY_SECONDS = 60;

function retryDelay(response: Response | null): number {
  const seconds = Number(response?.headers.get("Retry-After"));
  const wait =
    Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_RETRY_SECONDS;
  return Math.min(300, Math.max(30, wait)) * 1000;
}

/**
 * Shown while today's set does not exist. Asking for today's puzzles is what
 * makes the server build them, so this asks on arrival and keeps retrying
 * while the page is visible. `onReady` runs once a set exists.
 */
export function DailyNotReady({
  onReady,
  heading = "Today",
}: {
  onReady: () => void;
  /** Null when the page already has its own heading. */
  heading?: string | null;
}) {
  const [asking, setAsking] = useState(true);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const askRef = useRef<() => void>(() => {});

  useEffect(() => {
    let active = true;
    let busy = false;
    let nextAt = 0;
    let timer: number | undefined;

    const ask = async () => {
      if (busy) return;
      busy = true;
      window.clearTimeout(timer);
      setAsking(true);
      let response: Response | null = null;
      try {
        response = await fetch(`${API_BASE}/puzzles/today`, {
          credentials: "include",
          cache: "no-store",
        });
      } catch {
        response = null;
      }
      busy = false;
      if (!active) return;
      // On success the caller is about to replace this screen, so never show
      // the failure text in between.
      if (!response?.ok) setAsking(false);
      const delay = retryDelay(response);
      nextAt = Date.now() + delay;
      // Still scheduled after success, in case the caller could not move on.
      timer = window.setTimeout(() => {
        if (!document.hidden) void ask();
      }, delay);
      if (response?.ok) onReadyRef.current();
    };
    // A retry that came due in a hidden tab runs when the tab is shown again.
    const resume = () => {
      if (!document.hidden && Date.now() >= nextAt) void ask();
    };

    askRef.current = () => void ask();
    document.addEventListener("visibilitychange", resume);
    void ask();
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);

  const retry = useCallback(() => askRef.current(), []);

  return (
    <div className="space-y-4">
      {heading ? (
        <h1 className="font-display text-3xl font-bold tracking-tight text-paper">
          {heading}
        </h1>
      ) : null}
      <section className="panel flex flex-col items-start gap-4 p-6">
        <div role="status" className="space-y-1">
          <p className="text-lg font-semibold text-paper">
            {asking
              ? "Getting today's puzzles ready…"
              : "Today's puzzles aren't ready yet"}
          </p>
          <p className="text-base text-muted">
            {asking
              ? "The first visit of the day can take a minute."
              : "We couldn't get them just now. This page keeps trying while it's open."}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="button button-primary"
            onClick={retry}
            disabled={asking}
          >
            Try now
          </button>
          <Link className="button" href="/archive">
            Play a past day
          </Link>
          <Link className="button" href={UNLIMITED_ANIDLE_HREF}>
            Play Unlimited Anidle
          </Link>
        </div>
      </section>
    </div>
  );
}
