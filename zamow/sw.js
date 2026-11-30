// Offline cache for the ordering app. Bump VERSION when files change.
const VERSION = "sylwia-zamow-v36";
const ASSETS = ["./", "index.html", "app.css", "app.js", "products.js", "manifest.webmanifest",
  "icons/icon-192.png", "../img/favicon.svg", "../js/theme.js",
  "../fonts/jost-latin.woff2", "../fonts/jost-latin-ext.woff2"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Network first (fresh products), cache as fallback when offline.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok && new URL(e.request.url).origin === location.origin) {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request).then(r => r || caches.match("index.html")))
  );
});
