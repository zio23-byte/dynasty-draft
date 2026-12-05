/* Offline support: cache the app shell, serve it when there is no network.
   Bump VERSION whenever you change any file so phones pick up the update. */
const VERSION = "dd-1.10.0";
const SHELL = ["./", "index.html", "players.js", "engine.js", "online.js", "firebase-config.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (u.origin !== location.origin && u.hostname !== "www.gstatic.com") return;   // live game traffic (Firebase) is never cached
  // Network first so updates show up, cache as the offline fallback.
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      if (res.ok || res.type === "opaque") caches.open(VERSION).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then(m => m || caches.match("index.html")))
  );
});
