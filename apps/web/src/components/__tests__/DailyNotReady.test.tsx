import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

import { DailyNotReady } from "../DailyNotReady";

const failed = (retryAfter?: string) => ({
  ok: false,
  status: 503,
  headers: new Headers(retryAfter ? { "Retry-After": retryAfter } : {}),
});
const ready = { ok: true, status: 200, headers: new Headers() };

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
}

const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("DailyNotReady", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    setHidden(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    setHidden(false);
  });

  it("asks the server to build today's set and reports when it exists", async () => {
    fetchMock.mockResolvedValue(ready);
    const onReady = vi.fn();
    render(<DailyNotReady onReady={onReady} />);
    expect(screen.getByRole("status")).toHaveTextContent("Getting today");
    await flush();
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/puzzles\/today$/);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/aren't ready yet/)).toBeNull();
  });

  it("says so honestly, offers other games, and waits as long as asked", async () => {
    fetchMock.mockResolvedValue(failed("90"));
    const onReady = vi.fn();
    render(<DailyNotReady onReady={onReady} />);
    await flush();
    expect(screen.getByRole("status")).toHaveTextContent("aren't ready yet");
    expect(screen.getByRole("link", { name: /past day/ })).toHaveAttribute(
      "href",
      "/archive",
    );
    expect(screen.getByRole("link", { name: /Unlimited/ })).toHaveAttribute(
      "href",
      "/games/anidle/unlimited",
    );
    await flush(89_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValue(ready);
    await flush(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("survives a network error and retries on request", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    render(<DailyNotReady onReady={vi.fn()} />);
    await flush();
    fetchMock.mockResolvedValue(ready);
    fireEvent.click(screen.getByRole("button", { name: "Try now" }));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry in a hidden tab until it is shown again", async () => {
    fetchMock.mockResolvedValue(failed());
    render(<DailyNotReady onReady={vi.fn()} />);
    await flush();
    setHidden(true);
    await flush(600_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    setHidden(false);
    fireEvent(document, new Event("visibilitychange"));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops when the page is left", async () => {
    fetchMock.mockResolvedValue(failed());
    const { unmount } = render(<DailyNotReady onReady={vi.fn()} />);
    await flush();
    unmount();
    await flush(600_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
