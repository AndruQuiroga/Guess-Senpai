import type { GameDirectoryEntry } from "../config/games";

/** Asks before results played while signed out join the account. */
export function GuestResultsOffer({
  games,
  onAccept,
  onDecline,
}: {
  games: GameDirectoryEntry[];
  onAccept: () => void;
  onDecline: () => void;
}) {
  if (games.length === 0) return null;
  return (
    <section
      aria-label="Results from this device"
      className="panel flex flex-wrap items-center justify-between gap-3 p-4"
    >
      <div>
        <p className="text-base font-semibold text-paper">
          Add today&apos;s results from this device to your account?
        </p>
        <p className="text-sm text-muted">
          {games.map((game) => game.title).join(", ")}
        </p>
      </div>
      <div className="flex gap-3">
        <button
          type="button"
          className="button button-primary"
          onClick={onAccept}
        >
          Add
        </button>
        <button
          type="button"
          className="button border border-line-strong bg-panel-raised text-paper hover:bg-hover"
          onClick={onDecline}
        >
          No thanks
        </button>
      </div>
    </section>
  );
}
