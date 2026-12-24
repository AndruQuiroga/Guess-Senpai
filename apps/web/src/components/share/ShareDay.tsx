"use client";

import { createContext, useContext, type ReactNode } from "react";

import { useAccount, useAccountStreak } from "../../hooks/useAccount";
import { utcToday } from "../../utils/dailyIdentity";
import type { ShareDay } from "../../utils/share";

const ShareDateContext = createContext<string | null>(null);

/** Tells the result screens below which day's puzzle they belong to. */
export function ShareDayProvider({
  date,
  children,
}: {
  date: string;
  children: ReactNode;
}) {
  return (
    <ShareDateContext.Provider value={date}>
      {children}
    </ShareDateContext.Provider>
  );
}

/**
 * Returns the day for a share text, read when the player shares. Without a
 * provider or date it is today.
 */
export function useShareDay(date?: string): () => ShareDay {
  const provided = useContext(ShareDateContext);
  const { account } = useAccount();
  const { streak } = useAccountStreak();
  return () => {
    const today = utcToday();
    const day = date ?? provided ?? today;
    return {
      date: day,
      // A game left open past midnight has become an archive day.
      archive: day < today,
      // Until today's game reaches the server the count is still yesterday's.
      streak: account.authenticated && streak.playedToday ? streak.count : null,
      siteUrl: window.location.origin,
    };
  };
}
