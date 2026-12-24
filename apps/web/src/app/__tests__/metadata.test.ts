import { vi } from "vitest";

import { generateMetadata as archiveDay } from "../archive/[date]/page";
import { generateMetadata as gamePage } from "../games/[slug]/page";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));

const game = (slug: string, d?: string) =>
  gamePage({
    params: Promise.resolve({ slug }),
    searchParams: Promise.resolve({ d }),
  });

describe("link preview text", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("describes games and days without loading the puzzle", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await game("anidle")).title).toBe("Anidle");
    expect((await game("anidle", "2026-10-01")).title).toBe(
      "Anidle, October 1, 2026",
    );
    // A date that matches the pattern but doesn't exist must not throw.
    expect((await game("anidle", "2026-13-45")).title).toBe("Anidle");
    expect(
      (await archiveDay({ params: Promise.resolve({ date: "2026-10-01" }) }))
        .title,
    ).toBe("Puzzles from October 1, 2026");
    expect(
      (await archiveDay({ params: Promise.resolve({ date: "nope" }) })).title,
    ).toBe("Archive");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
