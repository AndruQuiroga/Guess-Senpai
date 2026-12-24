import Link from "next/link";

export default function ArchiveDayNotFound() {
  return (
    <section className="panel mx-auto flex max-w-xl flex-col items-start gap-4 p-6">
      <h1 className="font-display text-3xl font-bold tracking-tight text-paper">
        No puzzles for this day
      </h1>
      <p className="text-base text-muted">
        We don&apos;t have a puzzle set for that date. Pick another day from the
        archive or play today&apos;s.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link href="/archive" className="button button-primary">
          Browse the archive
        </Link>
        <Link
          href="/"
          className="button border border-line-strong bg-panel-raised text-paper hover:bg-hover"
        >
          Play today
        </Link>
      </div>
    </section>
  );
}
