import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const swSource = fs.readFileSync(path.resolve(__dirname, "../sw.js"), "utf8");
const CURRENT_CACHE = swSource.match(/const CACHE_NAME = "([^"]+)"/)[1];
const OLD_CACHE = "suivi-poids-old";

function createSwHarness({
  swUrl = "https://hugo-star13.github.io/suivi-perte-de-poids/sw.js",
  initialCaches = {},
  fetchImpl = async () => {
    throw new Error("Network unavailable");
  }
} = {}) {
  const listeners = new Map();
  const cacheStore = new Map();
  for (const [name, entries] of Object.entries(initialCaches)) {
    cacheStore.set(name, new Map(Object.entries(entries)));
  }

  const deletedCaches = [];
  const openedCaches = [];
  const precacheModes = [];
  let globalCacheMatchCalls = 0;

  function makeCacheHandle(name) {
    if (!cacheStore.has(name)) {
      cacheStore.set(name, new Map());
    }
    const entries = cacheStore.get(name);
    return {
      async addAll(urls) {
        for (const r of urls) {
          const u = typeof r === "string" ? r : r.url;
          if (typeof r !== "string") precacheModes.push(r.cache);
          entries.set(u, new Response(`precached:${u}`, { status: 200 }));
        }
      },
      async match(req, opts = {}) {
        const key = typeof req === "string" ? req : req.url;
        if (entries.has(key)) return entries.get(key);
        if (opts.ignoreSearch) {
          const stripped = key.split("?")[0];
          if (entries.has(stripped)) return entries.get(stripped);
        }
        return undefined;
      },
      async put(req, res) {
        const key = typeof req === "string" ? req : req.url;
        entries.set(key, res);
      }
    };
  }

  const caches = {
    async keys() {
      return [...cacheStore.keys()];
    },
    async delete(name) {
      deletedCaches.push(name);
      return cacheStore.delete(name);
    },
    async open(name) {
      openedCaches.push(name);
      return makeCacheHandle(name);
    },
    async match() {
      globalCacheMatchCalls += 1;
      throw new Error("Origin-wide caches.match() must not be called");
    }
  };

  const selfObj = {
    location: new URL(swUrl),
    skipWaiting: async () => {},
    clients: {
      claim: async () => {}
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    }
  };

  const context = vm.createContext({
    self: selfObj,
    caches,
    fetch: fetchImpl,
    URL,
    Response,
    Request: class extends Request {
      constructor(url, init) {
        super(new URL(url, swUrl), init);
      }
    },
    AbortController,
    setTimeout,
    clearTimeout
  });

  vm.runInContext(swSource, context, { filename: "sw.js" });

  async function dispatchInstall() {
    const waitPromises = [];
    for (const fn of listeners.get("install") || []) fn({ waitUntil: (p) => waitPromises.push(p) });
    await Promise.all(waitPromises);
  }

  async function dispatchActivate() {
    const waitPromises = [];
    const event = {
      waitUntil(p) {
        waitPromises.push(p);
      }
    };
    for (const fn of listeners.get("activate") || []) {
      fn(event);
    }
    await Promise.all(waitPromises);
  }

  async function dispatchFetch(request) {
    let fetchIntercepted = false;
    let responsePromise = null;
    const waitPromises = [];
    const event = {
      request,
      respondWith(p) {
        fetchIntercepted = true;
        responsePromise = Promise.resolve(p);
      },
      waitUntil(p) {
        waitPromises.push(p);
      }
    };
    for (const fn of listeners.get("fetch") || []) {
      fn(event);
    }
    const response = responsePromise ? await responsePromise : null;
    await Promise.all(waitPromises);
    return { fetchIntercepted, response };
  }

  return {
    precacheModes,
    dispatchInstall,
    dispatchActivate,
    dispatchFetch,
    deletedCaches,
    openedCaches,
    getGlobalCacheMatchCalls: () => globalCacheMatchCalls,
    getCacheNames: () => [...cacheStore.keys()]
  };
}

test("activate deletes only outdated suivi-poids-* caches and preserves sibling PWA caches", async () => {
  const harness = createSwHarness({
    initialCaches: {
      [OLD_CACHE]: {},
      [CURRENT_CACHE]: {},
      "bougies-v23": {},
      "gym-ready-app-0.1.9": {}
    }
  });

  await harness.dispatchActivate();

  assert.deepEqual(harness.deletedCaches, [OLD_CACHE]);
  assert.deepEqual(
    harness.getCacheNames().sort(),
    ["bougies-v23", "gym-ready-app-0.1.9", CURRENT_CACHE].sort()
  );
});

test("fetch ignores same-origin requests outside the app base path", async () => {
  const harness = createSwHarness({
    initialCaches: {
      [CURRENT_CACHE]: {},
      "bougies-v23": {
        "https://hugo-star13.github.io/bougies/index.html": new Response("bougies", { status: 200 })
      }
    }
  });

  const siblingResult = await harness.dispatchFetch({
    method: "GET",
    mode: "navigate",
    url: "https://hugo-star13.github.io/bougies/index.html"
  });
  assert.equal(siblingResult.fetchIntercepted, false);

  const prefixCollisionResult = await harness.dispatchFetch({
    method: "GET",
    mode: "navigate",
    url: "https://hugo-star13.github.io/suivi-perte-de-poids-other/index.html"
  });
  assert.equal(prefixCollisionResult.fetchIntercepted, false);
});

test("fetch handles in-scope navigation offline fallback using CACHE_NAME only", async () => {
  const harness = createSwHarness({
    initialCaches: {
      [CURRENT_CACHE]: {
        "./index.html": new Response("suivi-app-shell", { status: 200 })
      },
      "bougies-v23": {
        "https://hugo-star13.github.io/suivi-perte-de-poids/": new Response("wrong-cache", { status: 200 })
      }
    }
  });

  const result = await harness.dispatchFetch({
    method: "GET",
    mode: "navigate",
    url: "https://hugo-star13.github.io/suivi-perte-de-poids/?tab=today"
  });

  assert.equal(result.fetchIntercepted, true);
  assert.equal(harness.getGlobalCacheMatchCalls(), 0);
  assert.ok(harness.openedCaches.includes(CURRENT_CACHE));
  assert.equal(await result.response.text(), "suivi-app-shell");
});

test("fetch handles in-scope asset requests using CACHE_NAME only", async () => {
  const assetUrl = "https://hugo-star13.github.io/suivi-perte-de-poids/styles.css";
  const harness = createSwHarness({
    initialCaches: {
      [CURRENT_CACHE]: {
        [assetUrl]: new Response("/* suivi css */", { status: 200 })
      },
      "bougies-v23": {
        [assetUrl]: new Response("/* sibling css */", { status: 200 })
      }
    }
  });

  const result = await harness.dispatchFetch({
    method: "GET",
    mode: "no-cors",
    url: `${assetUrl}?v=1`
  });

  assert.equal(result.fetchIntercepted, true);
  assert.equal(harness.getGlobalCacheMatchCalls(), 0);
  assert.ok(harness.openedCaches.includes(CURRENT_CACHE));
  assert.equal(await result.response.text(), "/* suivi css */");
});

test("page and modules are served from the same precache even when the network has a newer page", async () => {
  const base = "https://hugo-star13.github.io/suivi-perte-de-poids/";
  const harness = createSwHarness({ fetchImpl: async () => new Response("newer deployment", { status: 200 }) });
  await harness.dispatchInstall();
  assert.ok(harness.precacheModes.length > 10);
  assert.ok(harness.precacheModes.every(mode => mode === "reload"), "precache must bypass the HTTP cache");

  const page = await harness.dispatchFetch({ method: "GET", mode: "navigate", url: base });
  const code = await harness.dispatchFetch({ method: "GET", mode: "cors", url: `${base}js/app.js` });
  assert.equal(await page.response.text(), `precached:${base}`);
  assert.equal(await code.response.text(), `precached:${base}js/app.js`);
});

test("the GitHub API used by the Gist backup is never intercepted", async () => {
  const harness = createSwHarness();
  for (const url of ["https://api.github.com/gists", "https://gist.githubusercontent.com/x/raw/file.json"]) {
    const result = await harness.dispatchFetch({ method: "GET", mode: "cors", url });
    assert.equal(result.fetchIntercepted, false);
  }
});
