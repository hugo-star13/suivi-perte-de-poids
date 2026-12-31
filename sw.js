const CACHE_PREFIX = "suivi-poids-";
const CACHE_NAME = "suivi-poids-v5";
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
  "./js/app.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const basePath = new URL("./", self.location.href).pathname;
  if (!url.pathname.startsWith(basePath)) return;

  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 2500);
        try {
          const res = await fetch(req, { signal: ctrl.signal });
          clearTimeout(timer);
          if (res?.ok && res.type === "basic") {
            const clone = res.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put(req, clone))
              .catch(() => {});
          }
          return res;
        } catch (_) {
          clearTimeout(timer);
          const cache = await caches.open(CACHE_NAME);
          const cached = await cache.match(req, { ignoreSearch: true });
          if (cached) return cached;
          return (await cache.match("./index.html")) || Response.error();
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req, { ignoreSearch: true });
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res?.ok && res.type === "basic") {
            const clone = res.clone();
            cache.put(req, clone).catch(() => {});
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(fetchPromise);
        return cached;
      }
      const netRes = await fetchPromise;
      return netRes || Response.error();
    })(),
  );
});
