export interface StreakSnapshot {
  count: number;
  lastCompleted: string | null;
  /** A game of today's set is finished and has reached the server. */
  playedToday: boolean;
}
