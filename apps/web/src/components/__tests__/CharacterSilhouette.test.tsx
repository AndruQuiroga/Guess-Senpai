import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

import CharacterSilhouette from "../CharacterSilhouette";
import type { GameProgress } from "../../types/progress";
import type {
  CharacterGuessEntry,
  CharacterSilhouetteGame,
} from "../../types/puzzles";

// What the title list shows; tests can swap it or take search offline.
const search = vi.hoisted(() => ({
  suggestions: [
    { id: 100, title: "Code Geass" },
    { id: 200, title: "FMA" },
  ],
  error: null as string | null,
}));
vi.mock("../../hooks/useTitleSuggestions", () => ({
  useTitleSuggestions: () => ({
    suggestions: search.error ? [] : search.suggestions,
    loading: false,
    error: search.error,
    pending: false,
    searchNow: () => undefined,
  }),
}));

const verifyGuessMock = vi.hoisted(() => vi.fn());
vi.mock("../../utils/verifyGuess", () => ({
  verifyGuess: (...args: unknown[]) => verifyGuessMock(...args),
}));

function card(
  id: number,
  name: string,
  anime: string,
  mediaId: number,
): CharacterGuessEntry {
  return {
    character: {
      id,
      name,
      image: `https://img.example/c${id}.jpg`,
      role: "Main",
    },
    characterAnswer: name,
    characterAliases: [name],
    animeAnswer: anime,
    animeAliases: [anime],
    reveal: { label: "Easy", filter: "none" },
    mediaId,
  };
}

const payload: CharacterSilhouetteGame = {
  spec: [],
  answer: "Code Geass",
  character: { id: 1, name: "Lelouch", image: "x" },
  rounds: [
    {
      order: 1,
      difficulty: 1,
      entries: [
        card(1, "Lelouch", "Code Geass", 100),
        card(2, "Edward Elric", "FMA", 200),
      ],
    },
    {
      order: 2,
      difficulty: 2,
      entries: [
        card(3, "Saitama", "One-Punch Man", 300),
        card(4, "Yato", "Noragami", 400),
      ],
    },
  ],
};

describe("CharacterSilhouette check-all rounds", () => {
  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    search.error = null;
  });

  it("starts on round 1 with every card shadowed, not revealed", () => {
    render(
      <CharacterSilhouette
        payload={payload}
        mediaId={100}
        onProgressChange={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: /Round 1 · Easy/ }),
    ).toHaveAttribute("aria-current", "step");
    const art = screen.getAllByRole("img", { name: /obscured/ });
    expect(art).toHaveLength(2);
    art.forEach((card) => {
      expect(card).toHaveAttribute("data-art", "zoom");
      expect(card).toHaveAttribute("data-level", "0");
      // Easy is a blurred, zoomed-in crop in full colour.
      const image = card.querySelector("img");
      expect(image?.style.transform).toBe("scale(2.6)");
      expect(image?.style.filter).toBe("blur(7px)");
    });
    expect(screen.queryByAltText("Lelouch")).toBeNull();
  });

  it("sharpens one card for a cost", () => {
    const progress = vi.fn();
    render(
      <CharacterSilhouette
        payload={payload}
        mediaId={100}
        onProgressChange={progress}
      />,
    );
    fireEvent.click(
      screen.getAllByRole("button", { name: /Buy a clearer view/ })[1],
    );
    const art = screen.getAllByRole("img", { name: /obscured/ });
    expect(art[0]).toHaveAttribute("data-level", "0");
    expect(art[1]).toHaveAttribute("data-level", "1");
    expect(progress.mock.calls.at(-1)?.[0].rounds[0]).toMatchObject({
      hints: 1,
      answers: { cardHints: { 1: 1 } },
    });
  });

  it("shows black-and-white close-ups in Medium and colour mosaics in Hard", () => {
    const rounds = [2, 3].map((difficulty) => ({
      order: difficulty,
      difficulty,
      entries: [
        card(difficulty * 10, "A", "Show A", difficulty * 100),
        card(difficulty * 10 + 1, "B", "Show B", difficulty * 100 + 1),
      ],
    }));
    for (const round of rounds) {
      const view = render(
        <CharacterSilhouette
          payload={{ ...payload, rounds: [round] }}
          mediaId={1}
          onProgressChange={vi.fn()}
        />,
      );
      const art = screen.getAllByRole("img", { name: /obscured/ });
      if (round.difficulty === 2) {
        expect(art.every((item) => item.dataset.art === "crop")).toBe(true);
        expect(art[0].querySelector("img")?.style.transform).toBe("scale(3.6)");
        expect(art[0].querySelector("img")?.style.filter).toBe("grayscale(1)");
        expect(
          screen.getByText("Black-and-white close-up"),
        ).toBeInTheDocument();
      } else {
        expect(art.every((item) => item.dataset.art === "mosaic")).toBe(true);
        expect(art[0].querySelector("canvas")).not.toBeNull();
        expect(screen.getByText("Mosaic")).toBeInTheDocument();
      }
      view.unmount();
    }
  });

  it("checks every card against its own character and anime", async () => {
    verifyGuessMock.mockImplementation(
      async (
        mediaId: number,
        anime: string,
        _id: unknown,
        options: { characterGuess?: string },
      ) => ({
        correct: false,
        animeMatch: mediaId === 100 && anime === "Code Geass",
        characterMatch: options.characterGuess
          ? options.characterGuess === "Lelouch"
          : null,
      }),
    );
    const progress = vi.fn();
    render(
      <CharacterSilhouette
        payload={payload}
        mediaId={100}
        onProgressChange={progress}
      />,
    );

    const names = screen.getAllByRole("combobox", { name: "Character name" });
    const animes = screen.getAllByRole("combobox", { name: "Anime title" });
    fireEvent.change(names[0], { target: { value: "Lelouch" } });
    fireEvent.change(animes[0], { target: { value: "Code Geass" } });
    fireEvent.change(names[1], { target: { value: "Wrong Name" } });
    fireEvent.click(screen.getByRole("button", { name: "Check all" }));

    // Card 1 fully right (500 of 500), card 2 wrong.
    expect(await screen.findByText("+500")).toBeInTheDocument();
    expect(verifyGuessMock).toHaveBeenCalledWith(100, "Code Geass", 100, {
      characterGuess: "Lelouch",
      characterId: null,
      targetCharacterId: 1,
    });
    expect(verifyGuessMock).toHaveBeenCalledWith(200, "", undefined, {
      characterGuess: "Wrong Name",
      characterId: null,
      targetCharacterId: 2,
    });
    // Results sit under each card instead of a table above them.
    expect(screen.queryByRole("table")).toBeNull();
    const second = screen.getByAltText("Edward Elric").closest("li")!;
    expect(second).toHaveTextContent("Wrong Name");
    expect(second).toHaveTextContent("Answer: Edward Elric");
    expect(second).toHaveTextContent("Wrong: Wrong Name");
    const first = screen.getByAltText("Lelouch").closest("li")!;
    expect(first).toHaveTextContent("Correct: Lelouch");
    expect(first).toHaveTextContent("Correct: Code Geass");
    const last = progress.mock.calls.at(-1)?.[0] as GameProgress;
    expect(last.rounds?.[0]).toMatchObject({ completed: true, points: 500 });
  });

  const field = (name: string, card: number) =>
    screen.getAllByRole("combobox", { name })[card];
  const type = (name: string, card: number, value: string) =>
    fireEvent.change(field(name, card), { target: { value } });

  it("accepts a typed first name but not a half-typed title", async () => {
    verifyGuessMock.mockResolvedValue({
      correct: true,
      animeMatch: false,
      characterMatch: true,
    });
    render(
      <CharacterSilhouette
        payload={payload}
        mediaId={100}
        onProgressChange={vi.fn()}
      />,
    );
    type("Character name", 1, "Edward");
    type("Anime title", 1, "FM");
    fireEvent.click(screen.getByRole("button", { name: "Check all" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Card 2: Pick a title from the list",
    );
    expect(verifyGuessMock).not.toHaveBeenCalled();

    type("Anime title", 1, "");
    fireEvent.click(screen.getByRole("button", { name: "Check all" }));
    expect(await screen.findByText("+250")).toBeInTheDocument();
    expect(verifyGuessMock).toHaveBeenCalledTimes(1);
    expect(verifyGuessMock).toHaveBeenCalledWith(200, "", undefined, {
      characterGuess: "Edward",
      characterId: null,
      targetCharacterId: 2,
    });
  });

  it("gives up with filled cards still counted and blank ones unchecked", async () => {
    verifyGuessMock.mockResolvedValue({
      correct: true,
      animeMatch: true,
      characterMatch: null,
    });
    render(
      <CharacterSilhouette
        payload={payload}
        mediaId={100}
        onProgressChange={vi.fn()}
      />,
    );
    type("Anime title", 0, "Code Geass");
    fireEvent.click(screen.getByRole("button", { name: "I don't know" }));
    fireEvent.click(screen.getByRole("button", { name: "Show the answer" }));
    expect(await screen.findByText("+250")).toBeInTheDocument();
    expect(verifyGuessMock).toHaveBeenCalledTimes(1);
  });

  it("keeps typed cards on this device, never as progress", () => {
    const progress = vi.fn();
    const game = (
      <CharacterSilhouette
        payload={payload}
        mediaId={100}
        onProgressChange={progress}
      />
    );
    const first = render(game);
    type("Character name", 1, "Edward");
    first.unmount();
    render(game);
    expect(field("Character name", 1)).toHaveValue("Edward");
    expect(field("Character name", 0)).toHaveValue("");
    expect(progress).not.toHaveBeenCalled();
  });

  it("refuses to check an empty lineup", async () => {
    render(
      <CharacterSilhouette
        payload={payload}
        mediaId={100}
        onProgressChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Check all" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "at least one card",
    );
    expect(verifyGuessMock).not.toHaveBeenCalled();
  });
});
