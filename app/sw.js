// Offline support: a collapse site rarely has Internet, so the app shell must load without it.
// Network-first (always the newest version when online), cache fallback when offline.
const CACHE = "rubbleseek-v8";
const SHELL = ["./", "index.html", "styles.css", "cp.css", "app.js", "sim.js", "room.js", "cp.js", "fx3d.js", "manifest.webmanifest", "icon.svg",
  "vendor/three/three.module.js", "vendor/three/three.core.js", "vendor/three/addons/environments/RoomEnvironment.js"];   // trainer + guide are cached on first open
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok && new URL(e.request.url).origin === location.origin) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
