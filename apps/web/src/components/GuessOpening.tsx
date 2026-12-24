"use client";

import { useCallback, useRef, useState } from "react";

import type { GameProgress } from "../types/progress";
import type { GuessOpeningRound } from "../types/puzzles";
import { verifyGuess } from "../utils/verifyGuess";
import { OpeningPlayer } from "./games/OpeningPlayer";
import {
  TitleGuessField,
  type TitleGuessFieldHandle,
} from "./games/TitleGuessField";
import {
  GameSummary,
  HintShop,
  LegacyFinished,
  RoundResult,
  RoundTabs,
} from "./rounds/RoundUI";
import {
  RoundActions,
  refuseTitles,
  useRoundSubmission,
  type SubmitMode,
} from "./rounds/RoundActions";
import {
  buildOutcome,
  difficultyLabel,
  line,
  ROUND_POINTS,
} from "./rounds/scoring";
import { useRoundDraft } from "./rounds/useRoundDraft";
import { useRoundGame, type RoundGameState } from "./rounds/useRoundGame";
import {
  matchesSeriesTitle,
  releaseYear,
  seasonBonusLines,
  SeasonBonusFields,
  seasonRoundMax,
} from "./rounds/SeasonBonus";

export const VIDEO_HINT_COST = 300;
export const GENRE_HINT_COST = 150;
export const YEAR_HINT_COST = 150;

/** The release year: from the round meta, or older payloads' "FALL 2019". */
function openingYear(round: GuessOpeningRound): number | null {
  return releaseYear(round.meta);
}

interface Props {
  payload: GuessOpeningRound[];
  initialProgress?: GameProgress;
  onProgressChange(state: GameProgress): void;
  nextSlug?: string | null;
}

export default function GuessOpening({
  payload,
  initialProgress,
  onProgressChange,
  nextSlug,
}: Props) {
  const game = useRoundGame({
    roundCount: payload.length,
    roundMaxPoints: payload.map((round) =>
      seasonRoundMax(ROUND_POINTS, round.meta),
    ),
    initialProgress,
    onProgressChange,
    puzzleKey: payload.map((round) => round.mediaId).join(":"),
  });
  const tabs = payload.map((round) => ({
    label: difficultyLabel(round.difficulty, round.order),
  }));

  if (payload.length === 0) {
    return (
      <p className="text-muted">
        Unable to load Guess the Opening right now. Please try again later.
      </p>
    );
  }
  if (game.legacyFinished) return <LegacyFinished nextSlug={nextSlug} />;

  return (
    <div className="space-y-5">
      <RoundTabs
        rounds={tabs}
        records={game.records}
        view={game.view}
        canView={game.canView}
        onSelect={game.goTo}
      />
      {game.view >= payload.length ? (
        <GameSummary
          title="Guess the Opening"
          nextSlug={nextSlug}
          rows={payload.map((round, index) => ({
            label: `Round ${index + 1} · ${tabs[index].label}`,
            answer: round.answer,
            coverImage: round.solution.coverImage,
            points: game.records[index]?.outcome?.points ?? 0,
            max:
              game.records[index]?.outcome?.max ??
              seasonRoundMax(ROUND_POINTS, round.meta),
          }))}
        />
      ) : (
        <OpeningRound
          // A fresh player per round: the old one kept the first <source>.
          key={`${game.puzzleKey}:${game.view}`}
          index={game.view}
          round={payload[game.view]}
          label={`Round ${game.view + 1} · ${tabs[game.view].label}`}
          game={game}
          isLast={game.view === payload.length - 1}
        />
      )}
    </div>
  );
}

function OpeningRound({
  index,
  round,
  label,
  game,
  isLast,
}: {
  index: number;
  round: GuessOpeningRound;
  label: string;
  game: RoundGameState;
  isLast: boolean;
}) {
  const record = game.records[index];
  const fieldRef = useRef<TitleGuessFieldHandle | null>(null);
  const {
    draft,
    update,
    clear: clearDraft,
  } = useRoundDraft(`guess_the_opening:${game.puzzleKey}:${index}`, {
    title: "",
    bonus: { year: "", season: "", seasonNumber: "" },
  });
  const { title, bonus } = draft;
  const { busy, notice, setNotice, run } = useRoundSubmission(
    "Couldn't check your answer. Try again.",
  );
  const videoShown = Boolean(record.answers.video);
  const genreShown = Boolean(record.answers.genre);
  const yearShown = Boolean(record.answers.year);
  const genres = round.meta.genres ?? [];
  const year = openingYear(round);
  const hintCost =
    (videoShown ? VIDEO_HINT_COST : 0) +
    (genreShown ? GENRE_HINT_COST : 0) +
    (yearShown ? YEAR_HINT_COST : 0);
  const hasVideo = Boolean(round.clip.videoUrl);

  const submit = (mode: SubmitMode) => {
    const selection = fieldRef.current?.submit() ?? null;
    const guess = (selection?.value ?? title).trim();
    if (!guess && mode !== "give-up") {
      // One answer per round: never spend it on an accidental blank.
      setNotice({
        text: 'Type an anime title first, or press "I don\'t know".',
      });
      return;
    }
    const refusal = refuseTitles([selection], mode);
    if (refusal) {
      setNotice(refusal);
      if (!refusal.allowTyped) fieldRef.current?.focus();
      return;
    }
    void run(async () => {
      const correct =
        Boolean(guess) &&
        (matchesSeriesTitle(guess, round.meta) ||
          (await verifyGuess(round.mediaId, guess, selection?.suggestionId))
            .animeMatch);
      game.submitRound(index, {
        answers: {
          ...record.answers,
          title: guess,
          releaseYear: bonus.year,
          releaseSeason: bonus.season,
          seasonNumber: bonus.seasonNumber,
        },
        guesses: guess ? [guess] : [],
        outcome: buildOutcome(
          [
            line(
              "Anime",
              guess,
              round.answer,
              correct ? "correct" : "wrong",
              ROUND_POINTS,
            ),
            ...seasonBonusLines(round.meta, bonus, correct),
          ],
          hintCost,
          seasonRoundMax(ROUND_POINTS, round.meta),
        ),
      });
      clearDraft();
    });
  };

  const song = [
    round.meta.songTitle ? `“${round.meta.songTitle}”` : null,
    round.meta.artist,
  ]
    .filter(Boolean)
    .join(" by ");

  if (record.submitted && record.outcome) {
    return (
      <RoundResult
        roundLabel={label}
        outcome={record.outcome}
        answerTitle={round.answer}
        subtitle={[
          song,
          round.meta.sequence ? `OP ${round.meta.sequence}` : null,
          round.meta.season,
        ]
          .filter(Boolean)
          .join(" · ")}
        coverImage={round.solution.coverImage}
        aniListUrl={round.solution.aniListUrl}
        media={
          <OpeningPlayer
            clip={round.clip}
            showVideo
            unrestricted
            label={`Opening for ${round.answer}`}
          />
        }
        onNext={game.advance}
        nextLabel={isLast ? "See final score" : "Next round"}
      />
    );
  }

  return (
    <form
      // Only the buttons send a round in; Enter in a field never does.
      onSubmit={(event) => event.preventDefault()}
      className="space-y-5"
    >
      <OpeningPlayer
        clip={round.clip}
        showVideo={videoShown}
        label={`Round ${index + 1} opening clip`}
      />
      <HintShop
        max={seasonRoundMax(ROUND_POINTS, round.meta)}
        spent={hintCost}
        disabled={busy}
        onBuy={(id) => game.takeHint(index, { [id]: true })}
        clues={[
          ...(genres.length
            ? [
                {
                  id: "genre",
                  label: "Genres",
                  cost: GENRE_HINT_COST,
                  bought: genreShown,
                  reveal: genres.join(" · "),
                },
              ]
            : []),
          ...(year
            ? [
                {
                  id: "year",
                  label: "Release year",
                  cost: YEAR_HINT_COST,
                  bought: yearShown,
                  reveal: String(year),
                },
              ]
            : []),
          ...(hasVideo
            ? [
                {
                  id: "video",
                  label: "Video clue",
                  cost: VIDEO_HINT_COST,
                  bought: videoShown,
                  // The video gives away the most, so a cheaper clue comes first.
                  lockedReason:
                    genreShown || yearShown || (!genres.length && !year)
                      ? undefined
                      : "Buy the genres or year first",
                },
              ]
            : []),
        ]}
      />
      <div className="space-y-2">
        <label
          htmlFor={`opening-title-${index}`}
          className="text-sm font-semibold text-paper"
        >
          Which anime is this opening from?
        </label>
        <div>
          <TitleGuessField
            ref={fieldRef}
            id={`opening-title-${index}`}
            className="w-full"
            value={title}
            onValueChange={(next) => {
              setNotice(null);
              update((current) => ({ ...current, title: next }));
            }}
            onSubmit={() => undefined}
            submitOnEnter={false}
            disabled={busy}
            placeholder="Type an anime title…"
            ariaLabel="Opening anime title"
            suggestionsLabel="Opening title suggestions"
          />
        </div>
      </div>
      <SeasonBonusFields
        id={`opening-${index}`}
        meta={round.meta}
        value={bonus}
        onChange={(next) => update((current) => ({ ...current, bonus: next }))}
        disabled={busy}
      />
      <RoundActions
        busy={busy}
        notice={notice}
        onSubmit={submit}
        hasAnswer={Boolean(title.trim())}
        note="One answer per round. Any season of the show counts."
      />
    </form>
  );
}
