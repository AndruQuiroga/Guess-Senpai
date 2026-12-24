"use client";

import { createRef, useMemo, type RefObject } from "react";

import type { GameProgress } from "../types/progress";
import type {
  CharacterGuessEntry,
  CharacterGuessRound,
  CharacterSilhouetteGame,
} from "../types/puzzles";
import { verifyGuess } from "../utils/verifyGuess";
import {
  ART_LEVELS,
  ART_MODE_LABELS,
  CharacterArt,
  artModeFor,
} from "./games/CharacterArt";
import {
  TitleGuessField,
  type TitleGuessFieldHandle,
} from "./games/TitleGuessField";
import {
  GameSummary,
  HintButton,
  LegacyFinished,
  RoundResult,
  RoundTabs,
  VERDICT,
  useReportStake,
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
  formatPoints,
  isRightShow,
  type ScoreLine,
} from "./rounds/scoring";
import { useRoundDraft } from "./rounds/useRoundDraft";
import { useRoundGame, type RoundGameState } from "./rounds/useRoundGame";

export const SHARPEN_HINT_COST = 60;

interface CardHints {
  [cardIndex: string]: number;
}

function cardHints(answers: Record<string, unknown>): CardHints {
  const raw = answers.cardHints;
  return raw && typeof raw === "object" ? (raw as CardHints) : {};
}

interface Props {
  payload: CharacterSilhouetteGame;
  /** Fallback anime for cards from older payloads without their own id. */
  mediaId: number;
  initialProgress?: GameProgress;
  onProgressChange(state: GameProgress): void;
  nextSlug?: string | null;
}

export default function CharacterSilhouette({
  payload,
  mediaId,
  initialProgress,
  onProgressChange,
  nextSlug,
}: Props) {
  const rounds = payload.rounds.filter((round) => round.entries.length > 0);
  const game = useRoundGame({
    roundCount: rounds.length,
    initialProgress,
    onProgressChange,
    puzzleKey: rounds
      .map((round) =>
        round.entries.map((entry) => entry.character.id).join(","),
      )
      .join(":"),
  });
  const tabs = rounds.map((round) => ({
    label: difficultyLabel(round.difficulty, round.order),
  }));

  if (rounds.length === 0) {
    return (
      <p className="text-muted">Guess the Character is unavailable today.</p>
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
      {game.view >= rounds.length ? (
        <GameSummary
          title="Guess the Character"
          nextSlug={nextSlug}
          rows={rounds.map((round, index) => ({
            label: `Round ${index + 1} · ${tabs[index].label}`,
            answer: round.entries
              .map((entry) => entry.characterAnswer)
              .join(", "),
            coverImage: round.entries[0]?.character.image,
            points: game.records[index]?.outcome?.points ?? 0,
          }))}
        />
      ) : (
        <CharacterRound
          key={`${game.puzzleKey}:${game.view}`}
          index={game.view}
          round={rounds[game.view]}
          fallbackMediaId={mediaId}
          label={`Round ${game.view + 1} · ${tabs[game.view].label}`}
          game={game}
          isLast={game.view === rounds.length - 1}
        />
      )}
    </div>
  );
}

interface CardDraft {
  name: string;
  anime: string;
}

function CharacterRound({
  index,
  round,
  fallbackMediaId,
  label,
  game,
  isLast,
}: {
  index: number;
  round: CharacterGuessRound;
  fallbackMediaId: number;
  label: string;
  game: RoundGameState;
  isLast: boolean;
}) {
  const record = game.records[index];
  const entries = round.entries;
  const {
    draft: drafts,
    update: updateDrafts,
    clear: clearDraft,
  } = useRoundDraft<CardDraft[]>(
    `character_silhouette:${game.puzzleKey}:${index}`,
    entries.map(() => ({ name: "", anime: "" })),
  );
  const nameRefs = useMemo(
    () => entries.map(() => createRef<TitleGuessFieldHandle>()),
    [entries],
  );
  const animeRefs = useMemo(
    () => entries.map(() => createRef<TitleGuessFieldHandle>()),
    [entries],
  );
  const { busy, notice, setNotice, run } = useRoundSubmission(
    "Couldn't check your answers. Try again.",
  );

  const hintsByCard = cardHints(record.answers);
  const mode = artModeFor(round.difficulty);
  const spentOnCards = Object.values(hintsByCard).reduce(
    (sum, count) => sum + count * SHARPEN_HINT_COST,
    0,
  );
  const perCard = Math.floor(ROUND_POINTS / entries.length);
  const roundMax = perCard * entries.length;
  useReportStake(
    Math.max(0, roundMax - spentOnCards),
    roundMax,
    !record.submitted,
  );
  const half = Math.floor(perCard / 2);

  const update = (card: number, patch: Partial<CardDraft>) => {
    setNotice(null);
    updateDrafts((current) =>
      current.map((draft, at) =>
        at === card ? { ...draft, ...patch } : draft,
      ),
    );
  };
  const hasAnswer = drafts.some(
    (draft) => draft.name.trim() || draft.anime.trim(),
  );

  const checkAll = (mode: SubmitMode) => {
    if (!hasAnswer && mode !== "give-up") {
      setNotice({
        text: 'Fill in at least one card first, or press "I don\'t know".',
      });
      return;
    }
    // Names may stay as typed: a first or last name is enough.
    const names = nameRefs.map((ref) => ref.current?.submit() ?? null);
    const animes = animeRefs.map((ref) => ref.current?.submit() ?? null);
    const refusal = refuseTitles(animes, mode);
    if (refusal) {
      const card = animes.findIndex((selection) =>
        refuseTitles([selection], mode),
      );
      setNotice(
        refusal.allowTyped
          ? refusal
          : { text: `Card ${card + 1}: Pick a title from the list.` },
      );
      if (!refusal.allowTyped) animeRefs[card].current?.focus();
      return;
    }
    void run(async () => {
      const results = await Promise.all(
        entries.map(async (entry, card) => {
          const nameSel = names[card];
          const animeSel = animes[card];
          const name = (nameSel?.value ?? drafts[card].name).trim();
          const anime = (animeSel?.value ?? drafts[card].anime).trim();
          if (!name && !anime) {
            return { name, anime, nameOk: false, animeOk: false };
          }
          const result = await verifyGuess(
            entry.mediaId ?? fallbackMediaId,
            anime,
            animeSel?.suggestionId,
            {
              characterGuess: name || null,
              characterId: nameSel?.suggestionId ?? null,
              targetCharacterId: entry.character.id,
            },
          );
          return {
            name,
            anime,
            nameOk: Boolean(name) && result.characterMatch === true,
            animeOk: Boolean(anime) && result.animeMatch,
          };
        }),
      );
      const lines: ScoreLine[] = [];
      let hintCost = 0;
      results.forEach((result, card) => {
        const entry = entries[card];
        const cardLines = [
          line(
            `#${card + 1} Character`,
            result.name,
            entry.characterAnswer,
            result.nameOk ? "correct" : "wrong",
            half,
          ),
          line(
            `#${card + 1} Anime`,
            result.anime,
            entry.animeAnswer,
            result.animeOk ? "correct" : "wrong",
            perCard - half,
          ),
        ];
        lines.push(...cardLines);
        // A card's sharpen hints only cost what that card earned.
        const earned = cardLines.reduce((sum, item) => sum + item.points, 0);
        hintCost += Math.min(
          earned,
          (hintsByCard[card] ?? 0) * SHARPEN_HINT_COST,
        );
      });
      game.submitRound(index, {
        answers: {
          ...record.answers,
          cards: results.map(({ name, anime }) => ({ name, anime })),
        },
        guesses: results.flatMap(({ name, anime }) =>
          [name, anime].filter(Boolean),
        ),
        outcome: buildOutcome(lines, hintCost, perCard * entries.length),
      });
      clearDraft();
    });
  };

  if (record.submitted && record.outcome) {
    const lines = record.outcome.lines;
    return (
      <RoundResult
        roundLabel={label}
        outcome={record.outcome}
        answerTitle={`${entries.length} characters`}
        breakdown={false}
        onNext={game.advance}
        nextLabel={isLast ? "See final score" : "Next round"}
        media={
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {entries.map((entry, card) => (
              <RevealedCard
                key={entry.character.id}
                number={card + 1}
                entry={entry}
                name={lines[card * 2]}
                anime={lines[card * 2 + 1]}
                sharpened={hintsByCard[card] ?? 0}
              />
            ))}
          </ul>
        }
      />
    );
  }

  return (
    <form
      // Only the buttons send a round in; Enter in a field never does.
      onSubmit={(event) => event.preventDefault()}
      className="space-y-5"
    >
      <p className="text-sm text-muted">
        <span className="font-semibold text-paper">
          {ART_MODE_LABELS[mode]}
        </span>{" "}
        · Name each character and their anime, then check them all at once. Each
        card is worth {perCard} (half name, half anime). A first or last name is
        enough, and any season of the show counts.
      </p>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        {entries.map((entry, card) => {
          const sharpened = Math.min(ART_LEVELS - 1, hintsByCard[card] ?? 0);
          return (
            <li
              key={entry.character.id}
              className="space-y-3 rounded-lg border border-line-strong bg-panel p-3"
            >
              {/* Phones: small art beside the clue, fields at full width. */}
              <div className="flex items-start gap-3 sm:block sm:space-y-3">
                <div className="relative w-32 shrink-0 overflow-hidden rounded-md border border-line sm:w-full">
                  <CharacterArt
                    src={entry.character.image}
                    mode={mode}
                    level={sharpened}
                    seed={entry.character.id}
                    label={`Character ${card + 1}, obscured (${ART_MODE_LABELS[mode].toLowerCase()})`}
                  />
                  <span className="absolute left-2 top-2 rounded bg-ink px-2 py-0.5 text-xs font-bold text-paper">
                    #{card + 1}
                  </span>
                </div>
                <HintButton
                  label="Buy a clearer view"
                  cost={SHARPEN_HINT_COST}
                  disabled={sharpened >= ART_LEVELS - 1}
                  used="Clearest"
                  onClick={() =>
                    game.takeHint(index, {
                      cardHints: { ...hintsByCard, [card]: sharpened + 1 },
                    })
                  }
                />
              </div>
              <CardField
                id={`character-${index}-${card}-name`}
                label="Character name"
                source="characters"
                fieldRef={nameRefs[card]}
                value={drafts[card].name}
                onChange={(name) => update(card, { name })}
                disabled={busy}
              />
              <CardField
                id={`character-${index}-${card}-anime`}
                label="Anime title"
                source="titles"
                fieldRef={animeRefs[card]}
                value={drafts[card].anime}
                onChange={(anime) => update(card, { anime })}
                disabled={busy}
              />
            </li>
          );
        })}
      </ul>
      <RoundActions
        busy={busy}
        notice={notice}
        onSubmit={checkAll}
        submitLabel="Check all"
        hasAnswer={hasAnswer}
      />
    </form>
  );
}

function CardField({
  id,
  label,
  source,
  fieldRef,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  source: "titles" | "characters";
  fieldRef: RefObject<TitleGuessFieldHandle>;
  value: string;
  onChange(value: string): void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs font-semibold text-muted">
        {label}
      </label>
      <TitleGuessField
        ref={fieldRef}
        id={id}
        source={source}
        value={value}
        onValueChange={onChange}
        onSubmit={() => undefined}
        submitOnEnter={false}
        disabled={disabled}
        placeholder={label}
        ariaLabel={label}
        suggestionsLabel={`${label} suggestions`}
        suggestionLimit={6}
      />
    </div>
  );
}

function AnswerRow({ label, line }: { label: string; line?: ScoreLine }) {
  if (!line) return null;
  const verdict = VERDICT[line.verdict];
  const rightShow = isRightShow(line);
  return (
    <div className="space-y-0.5">
      <dt className="flex flex-wrap items-baseline justify-between gap-2 text-[0.65rem] font-bold uppercase tracking-wide text-muted">
        {label}
        <span className="tabular-nums normal-case tracking-normal">
          {formatPoints(line.points)} / {formatPoints(line.max)}
        </span>
      </dt>
      <dd className="break-words text-sm">
        <span className={`mr-1 font-bold ${verdict.tone}`} aria-hidden>
          {verdict.icon}
        </span>
        <span className="sr-only">
          {rightShow ? "Right show" : verdict.text}:{" "}
        </span>
        {rightShow ? (
          <>
            <span className="text-paper">{line.guess}</span>
            <span aria-hidden className="block text-xs text-muted">
              Right show
            </span>
            <span className="block font-semibold text-paper">
              <span className="sr-only">Answer: </span>
              {line.answer}
            </span>
          </>
        ) : line.verdict === "correct" ? (
          <span className="font-semibold text-paper">{line.answer}</span>
        ) : (
          <>
            <span
              className={line.guess ? "text-muted line-through" : "text-muted"}
            >
              {line.guess || "No answer"}
            </span>
            <span className="block font-semibold text-paper">
              <span className="sr-only">Answer: </span>
              {line.answer}
            </span>
          </>
        )}
      </dd>
    </div>
  );
}

/** A revealed card with its own answers, so results sit under each guess. */
function RevealedCard({
  number,
  entry,
  name,
  anime,
  sharpened,
}: {
  number: number;
  entry: CharacterGuessEntry;
  name?: ScoreLine;
  anime?: ScoreLine;
  sharpened: number;
}) {
  const right = [name, anime].filter(
    (item) => item?.verdict === "correct",
  ).length;
  const tone =
    right === 2
      ? "border-correct"
      : right === 1
        ? "border-close"
        : "border-line";
  return (
    <li
      className={`flex items-start gap-3 rounded-lg border-2 bg-ink p-3 sm:block sm:space-y-3 ${tone}`}
    >
      <div className="relative w-24 shrink-0 sm:w-full">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={entry.character.image}
          alt={entry.characterAnswer}
          className="aspect-[3/4] w-full rounded-md object-cover"
        />
        <span className="absolute left-2 top-2 rounded bg-ink px-2 py-0.5 text-xs font-bold text-paper">
          #{number}
        </span>
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        <dl className="space-y-2">
          <AnswerRow label="Character" line={name} />
          <AnswerRow label="Anime" line={anime} />
        </dl>
        {sharpened > 0 ? (
          <p className="text-xs text-muted">
            Sharpened {sharpened}×: −
            {formatPoints(
              Math.min(
                (name?.points ?? 0) + (anime?.points ?? 0),
                sharpened * SHARPEN_HINT_COST,
              ),
            )}
          </p>
        ) : null}
      </div>
    </li>
  );
}
