import { useState } from "react";

import { revealProps } from "./reveal";
import {
  LIST_COLUMNS,
  SCALAR_COLUMNS,
  TONE_CLASS,
  listFeedback,
  listTile,
  scalarFeedback,
  scalarTile,
  type AnidleEvaluationView,
  type ListKey,
  type ScalarTile,
} from "./tiles";

/** Longer lists fold behind a "+n more" button to keep a card short. */
const LIST_PREVIEW: Partial<Record<ListKey, number>> = { tags: 3, studios: 2 };

/** The state in a word, so neither colour nor the arrow is the only signal. */
function stateWord(tile: ScalarTile): string {
  if (tile.tone === "correct") return "match";
  if (tile.icon === "?") return "no data";
  if (tile.tone === "close") return "close";
  return tile.icon === "↑" ? "higher" : "lower";
}

function ListValues({
  columnKey,
  evaluation,
}: {
  columnKey: ListKey;
  evaluation: AnidleEvaluationView;
}) {
  const [expanded, setExpanded] = useState(false);
  const items = listFeedback(evaluation, columnKey);
  const { matched, unmatched } = listTile(items, items.length);
  const all = [
    ...matched.map((value) => ({ value, match: true })),
    ...unmatched.map((value) => ({ value, match: false })),
  ];
  if (all.length === 0) {
    return <span className="text-xs text-muted">No data</span>;
  }
  const limit = LIST_PREVIEW[columnKey] ?? all.length;
  const shown = expanded ? all : all.slice(0, limit);
  return (
    <ul className="flex min-w-0 flex-wrap items-center gap-1">
      {shown.map((item) => (
        <li
          key={`${item.match ? "m" : "x"}-${item.value}`}
          data-tone={item.match ? "correct" : "wrong"}
          className={`min-w-0 break-words rounded px-1.5 py-0.5 text-xs font-semibold leading-tight ${
            item.match
              ? "bg-correct text-ink"
              : "border border-line bg-ink text-muted"
          }`}
        >
          <span aria-hidden>{item.match ? "✓ " : "✗ "}</span>
          <span className="sr-only">{item.match ? "match: " : "wrong: "}</span>
          {item.value}
        </li>
      ))}
      {all.length > limit ? (
        <li>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
            // A 44px touch target that doesn't make the row any taller.
            className="-my-3 inline-flex min-h-11 items-center"
          >
            <span className="rounded border border-line-strong bg-panel-raised px-1.5 py-0.5 text-xs font-semibold leading-tight text-paper">
              {expanded ? "Show less" : `+${all.length - limit} more`}
            </span>
          </button>
        </li>
      ) : null}
    </ul>
  );
}

function GuessCard({
  evaluation,
  attempt,
  animate,
}: {
  evaluation: AnidleEvaluationView;
  attempt: number;
  animate: boolean;
}) {
  return (
    <li
      data-solved={evaluation.correct ? "true" : undefined}
      className={`space-y-2 rounded-lg border p-2 ${
        evaluation.correct
          ? "border-correct bg-correct-soft"
          : "border-line bg-surface-raised"
      }`}
    >
      <div className="flex items-center gap-2">
        {evaluation.coverImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={evaluation.coverImage}
            alt=""
            width={32}
            height={46}
            className="h-[2.875rem] w-8 shrink-0 rounded-sm object-cover"
          />
        ) : null}
        <div className="min-w-0">
          <h3 className="line-clamp-2 break-words text-base font-semibold leading-snug text-paper">
            {evaluation.title}
          </h3>
          <p className="text-xs text-muted">
            Guess {attempt}
            {evaluation.correct ? " · ✓ Correct answer" : null}
          </p>
        </div>
      </div>
      <ul className="grid grid-cols-4 gap-1">
        {SCALAR_COLUMNS.map((column, index) => {
          const tile = scalarTile(
            column.key,
            scalarFeedback(evaluation, column.key),
          );
          const reveal = revealProps(animate ? index : null);
          return (
            <li
              key={column.key}
              data-tone={tile.tone}
              className={`min-w-0 rounded-md border px-1 py-1 text-center ${TONE_CLASS[tile.tone]} ${reveal.className}`}
              style={reveal.style}
            >
              <span className="sr-only">
                {tile.season ? `${tile.label}, ${tile.season}` : tile.label}
              </span>
              <span aria-hidden className="block leading-tight">
                <span className="block text-[0.625rem] font-semibold">
                  {column.label}
                </span>
                <span className="block whitespace-nowrap text-sm font-bold">
                  {tile.value} {tile.icon}
                </span>
                <span className="block text-[0.625rem] font-semibold">
                  {stateWord(tile)}
                </span>
                {tile.season ? (
                  <span className="block text-[0.625rem] capitalize">
                    {tile.season}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      <dl className="flex flex-wrap gap-x-4 gap-y-1.5">
        {LIST_COLUMNS.map((column) => (
          <div
            key={column.key}
            className={`flex min-w-0 items-baseline gap-1.5 ${
              column.cap === 1 ? "" : "w-full"
            }`}
          >
            <dt className="w-12 shrink-0 text-xs text-muted">{column.label}</dt>
            <dd className="min-w-0">
              <ListValues columnKey={column.key} evaluation={evaluation} />
            </dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

/** The phone layout: one compact card per guess, in the order given. */
export function GuessCards({
  rows,
  animateIndex,
}: {
  rows: { evaluation: AnidleEvaluationView; index: number }[];
  animateIndex: number | null;
}) {
  return (
    <ol
      reversed
      aria-label="Guesses, newest first"
      className="list-none space-y-2"
    >
      {rows.map(({ evaluation, index }) => (
        <GuessCard
          key={index}
          evaluation={evaluation}
          attempt={index + 1}
          animate={animateIndex === index}
        />
      ))}
    </ol>
  );
}
