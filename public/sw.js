// Private SSR and RSC responses are never cached. Offline data is an explicit,
// account-scoped shopping snapshot owned by offline-shopping-store.js.
const CACHE = "hestia-public-v4";
const PUBLIC_FILES = ["/offline-shopping.html", "/offline-shopping.js", "/offline-shopping-store.js", "/icon.png", "/apple-icon.png"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PUBLIC_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("hestia-") && key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (PUBLIC_FILES.includes(url.pathname) || url.pathname.startsWith("/_next/static/")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(request);
      if (PUBLIC_FILES.includes(url.pathname)) {
        try {
          const fresh = await fetch(request);
          if (fresh.ok && !fresh.redirected) { await cache.put(request, fresh.clone()); return fresh; }
          if (hit) return hit;
          return fresh;
        } catch { return hit || Response.error(); }
      }
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok && !response.redirected) await cache.put(request, response.clone());
      return response;
    })());
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await caches.match("/offline-shopping.html")) || new Response("Offline. Reconnect to open Hestia.", { headers: { "Content-Type": "text/plain" } })));
  }
});
