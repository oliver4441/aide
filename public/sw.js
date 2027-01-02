const VERSION = "v8";
const CACHE_NAME = `aide-${VERSION}`;
const OFFLINE_PAGE = "/offline.html";

const STATIC_ASSETS = [
  "/",
  "/offline.html",
  "/manifest.webmanifest",
  "/logo.jpg",
];

function cacheResponse(event, request, response) {
  if (!response || !response.ok) return;
  const copy = response.clone();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.put(request, copy))
      .catch(() => {}),
  );
}

async function networkFirst(event, request) {
  try {
    const response = await fetch(request);
    cacheResponse(event, request, response);
    return response;
  } catch {
    return (
      (await caches.match(request)) ||
      (await caches.match(OFFLINE_PAGE)) ||
      Response.error()
    );
  }
}

async function cacheFirst(event, request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    cacheResponse(event, request, response);
    return response;
  } catch {
    return cached || Response.error();
  }
}

async function staleWhileRevalidate(event, request) {
  const cached = await caches.match(request);
  const network = fetch(request)
    .then((response) => {
      cacheResponse(event, request, response);
      return response;
    })
    .catch(() => cached || Response.error());
  return cached || network;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(STATIC_ASSETS.map((path) => cache.add(path)))),
  );
  // No skipWaiting here — UpdatePrompt controls activation.
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// Background Sync: when the browser reports connectivity is back, wake any open
// Aide window so the app-level sync engine can push the outbox and pull changes.
self.addEventListener("sync", (event) => {
  if (event.tag !== "aide-sync") return;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => clients.forEach((c) => c.postMessage({ type: "AIDE_SYNC_WAKE" }))),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only same-origin GET requests can be cached. This excludes POST mutations,
  // chrome-extension:// URLs and third-party origins, which CacheStorage rejects.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Authenticated API responses belong in IndexedDB, never CacheStorage.
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(event, request));
    return;
  }

  const isStatic =
    request.destination === "style" ||
    request.destination === "script" ||
    request.destination === "font" ||
    /\.(js|css|woff2?|map)$/i.test(url.pathname);

  if (isStatic) {
    event.respondWith(cacheFirst(event, request));
    return;
  }

  event.respondWith(staleWhileRevalidate(event, request));
});
