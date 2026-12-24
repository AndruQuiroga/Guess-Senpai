import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  forwardRef,
  useImperativeHandle,
  type ComponentProps,
  type Ref,
} from "react";
import { vi } from "vitest";

import Anidle from "../Anidle";
import type {
  TitleGuessField,
  TitleGuessFieldHandle,
  TitleGuessSelection,
} from "../games/TitleGuessField";

const state = vi.hoisted(() => ({
  selection: null as TitleGuessSelection | null,
}));
const evaluate = vi.hoisted(() =>
  vi.fn(async () => {
    throw new Error("API unavailable");
  }),
);

vi.mock("../../utils/evaluateAnidleGuess", () => ({
  evaluateAnidleGuess: evaluate,
  evaluateAnidleGuessBatch: evaluate,
}));

// The field reports whether the typed title was resolved; this stub fixes it.
vi.mock("../games/TitleGuessField", () => ({
  TitleGuessField: forwardRef(function StubField(
    props: ComponentProps<typeof TitleGuessField>,
    ref: Ref<TitleGuessFieldHandle>,
  ) {
    useImperativeHandle(ref, () => ({
      submit: () => state.selection,
      focus: () => {},
      close: () => {},
    }));
    return (
      <>
        <button type="button" onClick={() => props.onSubmit(state.selection!)}>
          press enter
        </button>
        <button type="button" onClick={() => props.onValueChange("x")}>
          type
        </button>
      </>
    );
  }),
}));

function renderGame() {
  render(
    <Anidle
      mediaId={1}
      payload={{
        rules: {
          version: "3",
          max_attempts: 20,
          hint_after_incorrect: [3, 6, 9],
        },
        spec: [],
        answer: "Answer",
        hints: { genres: [], tags: [], synopsis: [] },
      }}
      onProgressChange={vi.fn()}
    />,
  );
}

describe("Anidle with an unresolved title", () => {
  beforeEach(() => {
    evaluate.mockClear();
  });

  it.each(["press enter", "Submit Guess"])("refuses it on %s", (name) => {
    state.selection = { value: "Half typ", resolved: false };
    renderGame();
    fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByText("Pick a title from the list")).toBeInTheDocument();
    expect(evaluate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "type" }));
    expect(screen.queryByText("Pick a title from the list")).toBeNull();
  });

  it("asks before sending typed text while search is down", async () => {
    state.selection = {
      value: "Typed",
      resolved: false,
      searchUnavailable: true,
    };
    renderGame();
    fireEvent.click(screen.getByRole("button", { name: "Submit Guess" }));
    expect(evaluate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Use it as typed" }));
    await waitFor(() => expect(evaluate).toHaveBeenCalledOnce());
    expect(evaluate).toHaveBeenCalledWith(
      expect.objectContaining({ guess: "Typed", guessMediaId: undefined }),
    );
  });

  it("submits a picked title at once", async () => {
    state.selection = { value: "Picked", suggestionId: 4, resolved: true };
    renderGame();
    fireEvent.click(screen.getByRole("button", { name: "press enter" }));
    await waitFor(() => expect(evaluate).toHaveBeenCalledOnce());
    expect(await screen.findByText("API unavailable")).toBeInTheDocument();
  });
});
