"use client";

import { useEffect, useId, useRef, useState } from "react";

interface GiveUpProps {
  onGiveUp(): void;
  /** While a guess is being checked. */
  disabled?: boolean;
}

/** "I give up", with a confirmation step because it can't be undone. */
export function GiveUp({ onGiveUp, disabled = false }: GiveUpProps) {
  const [confirming, setConfirming] = useState(false);
  const promptId = useId();
  const openRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    // Focus follows the swap between the button and its confirmation.
    if (confirming) keepRef.current?.focus();
    else if (wasConfirming.current) openRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  if (!confirming) {
    return (
      <button
        ref={openRef}
        type="button"
        disabled={disabled}
        onClick={() => setConfirming(true)}
        className="inline-flex min-h-11 items-center rounded-md text-sm text-muted underline hover:text-paper disabled:cursor-not-allowed disabled:opacity-60"
      >
        I give up
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-labelledby={promptId}
      onKeyDown={(event) => {
        if (event.key === "Escape") setConfirming(false);
      }}
      className="space-y-3 rounded-md border border-line-strong bg-panel p-3"
    >
      <p id={promptId} className="text-sm text-paper">
        Give up on this one? You&apos;ll see the answer and score 0. This
        can&apos;t be undone.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          ref={keepRef}
          type="button"
          aria-describedby={promptId}
          onClick={() => setConfirming(false)}
          className="button button-primary"
        >
          Keep guessing
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onGiveUp}
          className="button border border-line-strong bg-panel-raised text-paper hover:bg-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          Give up and show the answer
        </button>
      </div>
    </div>
  );
}
