import { render } from "@testing-library/react";
import { vi } from "vitest";

import { GameNotReady } from "../GameNotReady";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const daily = vi.hoisted(() => ({ published: null as boolean | null }));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../../hooks/useDailyAvailability", () => ({
  useDailyAvailability: () => ({ ...daily, refresh: vi.fn() }),
}));
vi.mock("../DailyNotReady", () => ({ DailyNotReady: () => null }));

describe("GameNotReady", () => {
  beforeEach(() => router.refresh.mockClear());

  it("reloads the game once another visitor's request publishes the set", () => {
    daily.published = false;
    const { rerender } = render(<GameNotReady />);
    expect(router.refresh).not.toHaveBeenCalled();
    daily.published = true;
    rerender(<GameNotReady />);
    rerender(<GameNotReady />);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("does not loop when availability already said published", () => {
    daily.published = true;
    const { rerender } = render(<GameNotReady />);
    rerender(<GameNotReady />);
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
