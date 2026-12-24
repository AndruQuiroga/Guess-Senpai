"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { DATE_PATTERN, utcToday } from "../utils/dailyIdentity";
import { getPuzzleTitleFromSlug } from "../utils/puzzleTitles";

interface Props {
  nextSlug?: string | null;
  className?: string;
}

function buildClassName(base: string, extra?: string) {
  return extra ? `${base} ${extra}` : base;
}

/**
 * Where to go after a game: the next one, or back to the day's list. `?d=`
 * is kept so a past day is played through in that day's own set.
 */
export function useNextPuzzleLink(nextSlug?: string | null): {
  href: string;
  label: string;
} {
  const requested = useSearchParams()?.get("d");
  const day = requested && DATE_PATTERN.test(requested) ? requested : null;
  if (nextSlug) {
    return {
      href: `/games/${nextSlug}${day ? `?d=${day}` : ""}`,
      label: `Play ${getPuzzleTitleFromSlug(nextSlug) ?? "the next game"}`,
    };
  }
  return day && day < utcToday()
    ? { href: `/archive/${day}`, label: "Back to this day" }
    : { href: "/", label: "Back to Today" };
}

export default function NextPuzzleButton({ nextSlug, className }: Props) {
  const { href, label } = useNextPuzzleLink(nextSlug);

  return (
    <Link
      href={href}
      className={buildClassName(
        "button button-primary mt-3 w-full sm:w-auto",
        className,
      )}
    >
      {label}
      <span aria-hidden>→</span>
    </Link>
  );
}
