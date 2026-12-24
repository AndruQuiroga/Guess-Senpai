import { pickNextGame } from "../nextGame";

const games = [
  { slug: "character-silhouette", gameKey: "character_silhouette" as const },
  { slug: "anidle", gameKey: "anidle" as const },
  { slug: "poster-zoomed", gameKey: "poster_zoomed" as const },
];
const lost = { completed: false, round: 1, guesses: [], gaveUp: true };
const won = { completed: true, round: 1, guesses: [] };

describe("pickNextGame", () => {
  it("puts headline games first and skips the current one", () => {
    expect(pickNextGame(games, {}, "anidle")).toBe("poster-zoomed");
  });

  it("skips every finished game, lost ones included", () => {
    expect(pickNextGame(games, { anidle: lost }, "poster-zoomed")).toBe(
      "character-silhouette",
    );
    expect(
      pickNextGame(
        games,
        { anidle: lost, poster_zoomed: won },
        "character-silhouette",
      ),
    ).toBeNull();
  });
});
