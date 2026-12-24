"use client";

import { useEffect, useId, useRef, useState } from "react";

type Result = { kind: "copied" } | { kind: "manual"; text: string } | null;

const isCancel = (error: unknown) =>
  (error as { name?: unknown } | null)?.name === "AbortError";

interface ShareButtonProps {
  /** Built on click, so it always has the latest result and the page's URL. */
  buildText: () => string;
  label?: string;
}

/**
 * Opens the system share sheet, else copies the text, else shows it to be
 * copied by hand. Closing the share sheet is not an error and says nothing.
 */
export function ShareButton({
  buildText,
  label = "Share result",
}: ShareButtonProps) {
  const [result, setResult] = useState<Result>(null);
  const busy = useRef(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const manualText = result?.kind === "manual" ? result.text : null;

  useEffect(() => {
    if (manualText === null) return;
    fieldRef.current?.focus();
    fieldRef.current?.select();
  }, [manualText]);

  const share = async () => {
    // A second share sheet can't open over the first one.
    if (busy.current) return;
    busy.current = true;
    setResult(null);
    const text = buildText();
    try {
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ text });
          return;
        } catch (error) {
          if (isCancel(error)) return;
        }
      }
      try {
        await navigator.clipboard.writeText(text);
        setResult({ kind: "copied" });
      } catch {
        setResult({ kind: "manual", text });
      }
    } finally {
      busy.current = false;
    }
  };

  return (
    <div className="flex min-w-0 flex-col items-start">
      <button
        type="button"
        className="button border border-line-strong bg-panel-raised text-paper hover:bg-hover"
        onClick={() => void share()}
      >
        {label}
      </button>
      {/* Always present, so screen readers announce what appears in it. */}
      <p role="status" className="text-sm text-muted [&:not(:empty)]:mt-2">
        {result?.kind === "copied"
          ? "Copied. Paste it anywhere."
          : manualText !== null
            ? "Couldn't copy automatically. Copy the text below."
            : null}
      </p>
      {manualText !== null ? (
        <div className="mt-2 w-full">
          <label htmlFor={fieldId} className="sr-only">
            Text to share
          </label>
          <textarea
            id={fieldId}
            ref={fieldRef}
            readOnly
            rows={manualText.split("\n").length}
            value={manualText}
            onFocus={(event) => event.currentTarget.select()}
            className="w-full min-w-[16rem] resize-none rounded-md border border-line-strong bg-ink p-3 text-base text-paper"
          />
        </div>
      ) : null}
    </div>
  );
}
