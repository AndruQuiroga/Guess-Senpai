import type { Metadata } from "next";

import { MIN_WIN_POINTS } from "../../components/anidle/hints";
import { PanelSection } from "../../components/PanelSection";

export const metadata: Metadata = {
  title: "How to play",
  description:
    "Rules, scoring, clues and streaks for GuessSenpai's daily anime puzzles.",
};

export default function HowToPlayPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-12">
      <header className="space-y-4">
        <h1 className="text-4xl font-display font-semibold tracking-tight text-paper sm:text-5xl">
          How to Play
        </h1>
        <p className="text-lg leading-relaxed text-muted">
          Two games make up each day: Anidle and Poster Zoomed. The rest are
          under More puzzles, for when you want to keep going.
        </p>
      </header>

      <div className="space-y-8">
        <PanelSection
          id="daily-score"
          className="scroll-mt-32 md:scroll-mt-20"
          innerClassName="space-y-4"
        >
          <h2 className="text-2xl font-display font-semibold tracking-tight text-paper">
            Daily score
          </h2>
          <ul className="list-disc space-y-3 pl-6 text-base leading-relaxed text-muted marker:text-signal-text">
            <li>
              Your daily score adds up Anidle and Poster Zoomed, worth up to
              3,000 points each.
            </li>
            <li>
              More puzzles have their own scores and don&apos;t change your
              daily score. Most are worth up to 3,000; Guess the Opening can
              reach 4,200 with bonuses.
            </li>
            <li>
              Clues are optional and cost points. The most you can score depends
              on what is known about that day&apos;s anime.
            </li>
            <li>
              The score is worked out on your device for fun. It is not a
              ranking.
            </li>
          </ul>
        </PanelSection>

        <PanelSection
          id="streak"
          className="scroll-mt-32 md:scroll-mt-20"
          innerClassName="space-y-4"
        >
          <h2 className="text-2xl font-display font-semibold tracking-tight text-paper">
            Streak
          </h2>
          <ul className="list-disc space-y-3 pl-6 text-base leading-relaxed text-muted marker:text-signal-text">
            <li>
              Finish any one game that day, from the daily two or More puzzles,
              to keep your streak going.
            </li>
            <li>
              You don&apos;t have to win. Running out of guesses or giving up
              still finishes a game.
            </li>
            <li>Days when the site had no puzzle don&apos;t break it.</li>
          </ul>
        </PanelSection>

        <PanelSection
          id="stuck"
          className="scroll-mt-32 md:scroll-mt-20"
          innerClassName="space-y-4"
        >
          <h2 className="text-2xl font-display font-semibold tracking-tight text-paper">
            Titles, and what to do when stuck
          </h2>
          <ul className="list-disc space-y-3 pl-6 text-base leading-relaxed text-muted marker:text-signal-text">
            <li>Start typing, then pick a title from the list.</li>
            <li>
              In the round games, any season of the right show counts. Anidle
              wants the exact title, so another season is a miss.
            </li>
            <li>
              In the round games, choose &ldquo;I don&apos;t know&rdquo; to see
              the answer and move on. In Anidle, choose &ldquo;I give up&rdquo;
              after your first guess. That scores 0 and can&apos;t be undone.
            </li>
          </ul>
        </PanelSection>

        <PanelSection innerClassName="space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-display font-semibold tracking-tight text-paper">
              Anidle
            </h2>
            <p className="text-sm uppercase tracking-[0.24em] text-signal-text">
              Name the anime
            </p>
          </div>
          <ul className="list-disc space-y-3 pl-6 text-base leading-relaxed text-muted marker:text-signal-text">
            <li>
              Find one exact anime title in 20 guesses. Titles we can&apos;t
              find and repeats don&apos;t use up a guess.
            </li>
            <li>
              Each guess is compared with the answer on year, score, popularity,
              episodes, format, source, genres, tags and studio. Arrows point
              toward the answer.
            </li>
            <li>
              Clues for the genres, release year and synopsis unlock one by one
              as you miss. They are optional and cost points. The ? next to the
              game&apos;s title lists when each one unlocks that day.
            </li>
            <li>
              Solving on guess 1 earns 3,000 points and each extra guess costs a
              twentieth of that. Any win earns at least {MIN_WIN_POINTS}.
            </li>
          </ul>
        </PanelSection>

        <PanelSection innerClassName="space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-display font-semibold tracking-tight text-paper">
              Poster Zoomed
            </h2>
            <p className="text-sm uppercase tracking-[0.24em] text-signal-text">
              Reveal the key art
            </p>
          </div>
          <ul className="list-disc space-y-3 pl-6 text-base leading-relaxed text-muted marker:text-signal-text">
            <li>
              Three different anime, with Easy, Medium and Hard determined by
              popularity. Each starts with a cropped poster.
            </li>
            <li>
              Optional clues zoom out or reveal genres for a points cost. The
              full poster appears after submitting.
            </li>
            <li>
              The title earns 600 points. With the correct anime: a release year
              one off earns 50, exact year 100, exact year and
              Winter/Spring/Summer/Fall 200 total. Numbered season adds another
              200 when available.
            </li>
          </ul>
        </PanelSection>

        <PanelSection innerClassName="space-y-6">
          <h2 className="text-2xl font-display font-semibold text-paper">
            Poster Modified
          </h2>
          <p className="text-base leading-relaxed text-muted">
            A separate daily mode with spotlit, mosaic and shuffled-tile
            posters: one of each in a shuffled daily order. Difficulty follows
            anime popularity, independently of the effect. Each round uses a
            different anime, with the same 600 title points and optional bonuses
            as Poster Zoomed. Buy a clearer image or genres for a points cost.
          </p>
        </PanelSection>

        <PanelSection innerClassName="space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-display font-semibold tracking-tight text-paper">
              Redacted Synopsis
            </h2>
            <p className="text-sm uppercase tracking-[0.24em] text-signal-text">
              Decode the story
            </p>
          </div>
          <ul className="list-disc space-y-3 pl-6 text-base leading-relaxed text-muted marker:text-signal-text">
            <li>
              Three different anime, each with most of its synopsis blacked out.
            </li>
            <li>
              One answer per round. You can reveal a few words for a points
              cost.
            </li>
          </ul>
        </PanelSection>

        <PanelSection innerClassName="space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-display font-semibold tracking-tight text-paper">
              Guess the Character
            </h2>
            <p className="text-sm uppercase tracking-[0.24em] text-signal-text">
              Name the lineup
            </p>
          </div>
          <ul className="list-disc space-y-3 pl-6 text-base leading-relaxed text-muted marker:text-signal-text">
            <li>
              Each round shows four hidden characters, each from a different
              anime.
            </li>
            <li>
              Fill in every character&apos;s name and anime, then check them all
              at once. A first or last name is enough. Each card shows its own
              result.
            </li>
            <li>
              Every round uses popular characters: Easy is a blurred full-colour
              zoom, Medium a black-and-white close-up, Hard a full-colour
              mosaic. Buy a clearer view of a card for a points cost.
            </li>
          </ul>
        </PanelSection>

        <PanelSection innerClassName="space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-display font-semibold tracking-tight text-paper">
              Guess the Opening
            </h2>
            <p className="text-sm uppercase tracking-[0.24em] text-signal-text">
              Name that tune
            </p>
          </div>
          <ul className="list-disc space-y-3 pl-6 text-base leading-relaxed text-muted marker:text-signal-text">
            <li>
              This optional mode appears when playable opening clips are
              available.
            </li>
            <li>
              Name the anime for 1,000 points. With the correct anime: release
              year one off earns 50, exact year 100, exact year and release
              season 200 total. Numbered season adds another 200 when available,
              for up to 1,400 per round.
            </li>
          </ul>
        </PanelSection>
      </div>

      <p className="text-sm leading-relaxed text-muted">
        Tip: use{" "}
        <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 text-[0.7rem] uppercase tracking-[0.2em] text-muted">
          Ctrl
        </kbd>
        /
        <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 text-[0.7rem] uppercase tracking-[0.2em] text-muted">
          ⌘
        </kbd>{" "}
        +{" "}
        <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 text-[0.7rem] uppercase tracking-[0.2em] text-muted">
          Backspace
        </kbd>{" "}
        to clear your current guess field quickly.
      </p>
    </div>
  );
}
