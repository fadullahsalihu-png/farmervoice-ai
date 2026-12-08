const CACHE_VERSION = "farmervoice-shell-v1";
const PRECACHE = [
  "index.html",
  "evaluate.html",
  "tests.html",
  "manifest.webmanifest",
  "config.json",
  "advice.json",
  "i18n.json",
  "css/styles.css",
  "js/app.js",
  "js/model.js",
  "js/audio.js",
  "js/store.js",
  "js/storage.js",
  "js/reports.js",
  "js/map.js",
  "js/i18n.js",
  "js/validate.js",
  "js/tf-bootstrap.js",
  "js/tests.js",
  "js/evaluate.js",
  "vendor/tf.min.js",
  "vendor/leaflet/leaflet.js",
  "vendor/leaflet/leaflet.css",
  "vendor/leaflet/images/layers.png",
  "vendor/leaflet/images/layers-2x.png",
  "vendor/leaflet/images/marker-icon.png",
  "vendor/leaflet/images/marker-icon-2x.png",
  "vendor/leaflet/images/marker-shadow.png",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png"
];
const OPTIONAL_ASSETS = [
  "model/model.json",
  "model/metadata.json",
  "model/weights.bin",
  ...["c01", "c02", "c03", "c04", "c05", "c06", "c07", "c08", "c09", "c10", "c11", "c12"]
    .flatMap((id) => [`audio/ha/ha-${id}.mp3`, `audio/en/en-${id}.mp3`])
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await cache.addAll(PRECACHE.map((path) => new URL(path, self.registration.scope).href));
    for (const path of OPTIONAL_ASSETS) {
      try {
        const url = new URL(path, self.registration.scope);
        const response = await fetch(url);
        if (response.ok && response.type === "basic") await cache.put(url, response);
      } catch {
        continue;
      }
    }
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("farmervoice-shell-") && name !== CACHE_VERSION)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET") return;
  if (url.pathname.includes("/rest/v1/reports")) {
    event.respondWith(fetch(request, { cache: "no-store" }).catch(() => new Response(
      JSON.stringify({ error: "Offline. Report remains in the local queue." }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    )));
    return;
  }
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_VERSION);
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === "navigate") {
      const shell = await cache.match(new URL("index.html", self.registration.scope).href);
      if (shell) return shell;
    }
    return fetch(request);
  })());
});
