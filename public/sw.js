// Cache only public static assets. Private snapshots stay in the signed-in
// account’s browser storage and are removed on sign-out.
importScripts("/offline-version.js");
const CACHE = "hestia-public-" + self.hestiaOfflineVersion;
const PUBLIC_FILES = [
  "/offline-shopping.html",
  "/offline-shopping.js",
  "/offline-shopping-store.js",
  "/offline-cook.html",
  "/offline-reader.js",
  "/offline-kit.css",
  "/offline-appearance.js",
  "/icon.png",
  "/apple-icon.png",
];
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PUBLIC_FILES))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith("hestia-") && key !== CACHE).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("message", (event) => {
  if (event.data?.type === "check-reader" && event.ports[0]) {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE);
        const copies = await Promise.all(PUBLIC_FILES.map((url) => cache.match(url)));
        event.ports[0].postMessage(copies.every(Boolean));
      })(),
    );
  }
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (PUBLIC_FILES.includes(url.pathname) || url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        // The reader is a versioned set. A network refresh of individual
        // files would mix the new HTML with an older bundle when offline.
        const hit = await cache.match(PUBLIC_FILES.includes(url.pathname) ? url.pathname : request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok && !response.redirected) await cache.put(request, response.clone());
        return response;
      })(),
    );
    return;
  }
  if (request.mode === "navigate") {
    const fallback = url.pathname === "/shop" ? "/offline-shopping.html" : "/offline-cook.html";
    event.respondWith(
      fetch(request).catch(
        async () =>
          (await caches.match(fallback)) ||
          new Response("Offline. Reconnect to open Hestia.", { headers: { "Content-Type": "text/plain" } }),
      ),
    );
  }
});
