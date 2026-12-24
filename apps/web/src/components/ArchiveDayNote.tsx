import Link from "next/link";

/** Tells a past day's game apart from today's, which otherwise looks the same. */
export function ArchiveDayNote({ date }: { date: string }) {
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString("en", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <p className="text-sm text-muted">
      <Link
        href={`/archive/${date}`}
        className="inline-flex min-h-11 items-center font-semibold text-paper underline"
      >
        {day}
      </Link>{" "}
      · A past day, just for fun
    </p>
  );
}
