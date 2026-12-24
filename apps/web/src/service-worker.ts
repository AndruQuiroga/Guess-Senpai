/// <reference lib="webworker" />

declare const self: ServiceWorkerGlobalScope;

const CACHE_PREFIX = "guesssenpai";
/** Raise this to throw away everything older versions stored. */
const CACHE_VERSION = "v3";
const STATIC_CACHE = `${CACHE_PREFIX}-static-${CACHE_VERSION}`;

async function cacheFirst(
  cacheName: string,
  request: Request,
): Promise<Response> {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  if (response.ok) {
    cache.put(request, response.clone()).catch(() => {
      /* noop */
    });
  }
  return response;
}

self.addEventListener("install", () => {
  void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key.startsWith(CACHE_PREFIX) && key !== STATIC_CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  // Next puts a content hash in these paths, so a stored copy is never stale.
  if (
    url.origin === self.location.origin &&
    url.pathname.startsWith("/_next/static/")
  ) {
    event.respondWith(cacheFirst(STATIC_CACHE, request));
    return;
  }

  // Everything else goes to the network. The manifest and icons keep their
  // paths when they change, HTML may hold a daily snapshot or account state,
  // and a shared cache could leak stale or cross-account puzzle state.
});

self.addEventListener("message", (event) => {
  if (!event.data) {
    return;
  }
  if (event.data.type === "SKIP_WAITING") {
    void self.skipWaiting();
  }
});

export {};
