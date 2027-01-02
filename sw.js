const CACHE_PREFIX = "suivi-poids-";
const CACHE_NAME = "suivi-poids-v8-5dc8fd94";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.webmanifest",
  "./assets/icon.svg",
  "./assets/icon-180.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/icon-maskable-512.png",
  "./js/utils.js",
  "./js/calculator.js",
  "./js/recipes.js",
  "./js/off.js",
  "./js/storage.js",
  "./js/charts.js",
  "./js/scanner.js",
  "./js/vendor/barcode-detector/pure.js",
  "./js/vendor/barcode-detector/zxing_reader.wasm",
  "./js/sync.js",
  "./js/demo.js",
  "./js/app.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // "reload" skips the HTTP cache, so every file comes from the same deployment
      .then((cache) => cache.addAll(PRECACHE_ASSETS.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const basePath = new URL("./", self.location.href).pathname;
  if (!url.pathname.startsWith(basePath)) return;

  // Cache first for everything: the page and its modules always belong to the same version.
  // An update is downloaded whole by the next service worker, then used at the following launch.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: true })
      || (req.mode === "navigate" ? await cache.match("./index.html") : null);
    if (cached) return cached;
    return fetch(req).catch(() => Response.error());
  })());
});
