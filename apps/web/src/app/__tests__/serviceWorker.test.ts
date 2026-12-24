import { vi } from "vitest";

const ORIGIN = "https://site";

describe("service worker", () => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const deleted: string[] = [];

  beforeAll(async () => {
    vi.stubGlobal("self", {
      location: { origin: ORIGIN },
      clients: { claim: async () => undefined },
      skipWaiting: async () => undefined,
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        handlers[type] = handler;
      },
    });
    vi.stubGlobal("caches", {
      keys: async () => ["guesssenpai-static-v2", "someone-elses"],
      delete: async (key: string) => deleted.push(key),
      open: async () => ({ match: async () => new Response("stored") }),
    });
    await import("../../service-worker");
  });
  afterAll(() => vi.unstubAllGlobals());

  it("drops what older versions stored", async () => {
    let done: Promise<unknown> = Promise.resolve();
    handlers.activate({
      waitUntil: (work: Promise<unknown>) => (done = work),
    });
    await done;
    expect(deleted).toEqual(["guesssenpai-static-v2"]);
  });

  it("answers only for hashed build files, never the manifest or icons", () => {
    const answered = (path: string) => {
      const respondWith = vi.fn();
      handlers.fetch({
        request: { method: "GET", url: `${ORIGIN}${path}` },
        respondWith,
      });
      return respondWith.mock.calls.length > 0;
    };
    expect(answered("/_next/static/chunks/a.js")).toBe(true);
    for (const path of [
      "/",
      "/manifest.webmanifest",
      "/favicon.ico",
      "/icons/icon-192.png",
    ])
      expect(answered(path)).toBe(false);
  });

  it("no longer handles notifications", () => {
    expect(Object.keys(handlers).sort()).toEqual([
      "activate",
      "fetch",
      "install",
      "message",
    ]);
  });
});
