import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_PROFILE,
  validateProfile,
  validateMealEntry,
  validateMeasureEntry,
  getProfileMusclePct,
  evaluatePhaseTimeline,
  computeTargets
} from "../js/calculator.js";
import {
  mainBatches,
  breakfastRotations,
  snackRotations,
  getIngredientCategory,
  getPhaseAdjustedQty,
  getScaledRecipeMacros
} from "../js/recipes.js";
import {
  parseQtyWithUnit,
  computeFoodMacros,
  normalizeOffProduct,
  upsertSavedFood,
  toggleFavoriteFood,
  MAX_SAVED_FOODS
} from "../js/off.js";
import {
  STORAGE_KEYS,
  IDB_SYNC_DEBOUNCE_MS,
  persistAllState,
  persistStateKeys,
  flushPendingIdbSync,
  cancelPendingIdbSync,
  clearIdbMirror,
  syncStateToIdb,
  buildBackupObject,
  validateBackupObject,
  shouldRemindBackup
} from "../js/storage.js";
import {
  encryptBackupPayload,
  decryptBackupPayload,
  pushEncryptedGist,
  pullEncryptedGist
} from "../js/sync.js";
import { createDemoSnapshot } from "../js/demo.js";

test("computeTargets returns null when profile incomplete", () => {
  assert.equal(computeTargets(DEFAULT_PROFILE), null);
});

test("computeTargets supports variable deficits, Katch-McArdle and phases", () => {
  const baseProf = {
    configured: true,
    sex: "male",
    age: 32,
    heightCm: 178,
    weightKg: 84,
    targetWeightKg: 78,
    bodyFatPct: 21,
    leanMassKg: 66.4,
    useKatch: true,
    activity: 1.55,
    tdeeOverride: 3000,
    trainDays: 3,
    deficitTrain: 375,
    deficitOff: 625,
    protPerKg: 2.0,
    fatPerKg: 0.8
  };
  const base = computeTargets(baseProf, "s1_s3");
  assert.equal(base.kcalTrain, 2625);
  assert.equal(base.kcalOff, 2375);
  assert.equal(base.p, 170);

  const p1 = computeTargets(baseProf, "plateau1");
  assert.equal(p1.p, base.p);
  assert.ok(p1.l < base.l);
  assert.ok(p1.kcalAvg < base.kcalAvg);

  const db = computeTargets(baseProf, "diet_break");
  assert.equal(db.kcalAvg, 3000);
  assert.equal(db.p, base.p);
});

test("phase scaling keeps proteins, veggies, whole fruits and chia at 100%", () => {
  assert.equal(getIngredientCategory("Blanc de poulet"), "core");
  assert.equal(getIngredientCategory("Brocoli"), "core");
  assert.equal(getIngredientCategory("Graines de chia"), "core");
  assert.equal(getIngredientCategory("Pomme"), "core");
  assert.equal(getIngredientCategory("Riz basmati"), "carb");
  assert.equal(getIngredientCategory("Pommes de terre"), "carb");
  assert.equal(getIngredientCategory("Huile d'olive"), "fat");

  assert.equal(getPhaseAdjustedQty({ item: "Blanc de poulet", qty: 180, unit: "g" }, "plateau2"), 180);
  assert.equal(getPhaseAdjustedQty({ item: "Graines de chia", qty: 10, unit: "g" }, "plateau2"), 10);
  assert.ok(getPhaseAdjustedQty({ item: "Riz basmati", qty: 65, unit: "g" }, "plateau1") < 65);

  const scaled = getScaledRecipeMacros(breakfastRotations[0], "plateau1");
  assert.equal(scaled.p, breakfastRotations[0].macros.p);
  assert.ok(scaled.kcal < breakfastRotations[0].macros.kcal);
});

test("validateProfile migrates legacy deficit and cycleDelta", () => {
  const migrated = validateProfile({
    sex: "male",
    age: 30,
    heightCm: 175,
    weightKg: 80,
    targetWeightKg: 75,
    activity: 1.55,
    trainDays: 3,
    deficit: 500,
    cycleDelta: 125,
    protPerKg: 2.0,
    fatPerKg: 0.8
  }, true);
  assert.equal(migrated.deficitTrain, 375);
  assert.equal(migrated.deficitOff, 625);
});

test("backup validation accepts v1/v2, dedupes IDs and excludes secrets", () => {
  const snap = createDemoSnapshot("2026-12-01");
  const backup = buildBackupObject(snap);
  assert.equal(backup.version, 2);
  assert.equal(JSON.stringify(backup).includes("gistToken"), false);

  // Inject duplicate IDs
  backup.data.meals[1].id = backup.data.meals[0].id;
  backup.data.measures[1].id = backup.data.measures[0].id;
  delete backup.data.metaPhase;
  delete backup.data.savedFoods;

  const validated = validateBackupObject(backup);
  assert.equal(validated.metaPhase, "s1_s3");
  assert.deepEqual(validated.savedFoods, []);
  assert.equal(new Set(validated.meals.map(m => m.id)).size, validated.meals.length);
  assert.equal(new Set(validated.measures.map(m => m.id)).size, validated.measures.length);
});

test("shouldRemindBackup triggers after threshold", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  assert.equal(shouldRemindBackup("", 10, now).remind, true);
  assert.equal(shouldRemindBackup("2026-12-28T12:00:00Z", 10, now).remind, false);
  assert.equal(shouldRemindBackup("2026-12-19T12:00:00Z", 10, now).remind, true);
});

test("OFF parsing, units and kJ fallback handle null/empty kcal", () => {
  assert.deepEqual(parseQtyWithUnit("25 cl"), { value: 250, unit: "ml", rawLabel: "25 cl" });
  assert.deepEqual(parseQtyWithUnit("0,5 kg"), { value: 500, unit: "g", rawLabel: "0,5 kg" });

  const prod = normalizeOffProduct({
    code: "1234567890123",
    product_name_fr: "Boisson test",
    brands: ["fr:Marque"],
    serving_size: "250 ml",
    serving_quantity: 250,
    quantity: "1 L",
    product_quantity: 1,
    product_quantity_unit: "l",
    nutriments: {
      "energy-kcal_100g": null,
      "energy-kj_100g": 418.4,
      "proteins_100g": 3,
      "fat_100g": 1.5,
      "carbohydrates_100g": 5
    }
  });
  assert.ok(prod);
  assert.equal(Math.round(prod.kcal100), 100);
  const unitIds = prod.units.map(u => u.id);
  assert.ok(unitIds.includes("ml") && unitIds.includes("cl") && unitIds.includes("portion") && unitIds.includes("pack"));
});

test("offline saved foods pin favorites and cap recents", () => {
  let list = [];
  for (let i = 0; i < MAX_SAVED_FOODS + 5; i++) {
    list = upsertSavedFood(list, {
      code: `ean_${i}`,
      name: `Aliment ${i}`,
      brand: "",
      kcal100: 100,
      prot100: 10,
      fat100: 2,
      carb100: 10,
      units: [{ id: "g", label: "g", gramsPerUnit: 1, metricUnit: "g", defaultQty: 100, isMetric: true }]
    }, { nowMs: 1000 + i });
  }
  assert.equal(list.length, MAX_SAVED_FOODS);
  list = toggleFavoriteFood(list, list[list.length - 1], 99999);
  assert.equal(list[0].favorite, true);
});

test("AES-GCM encryption round-trip works and rejects wrong password", async () => {
  const payload = { app: "plan-alimentaire-seche", version: 2, data: { meals: [], measures: [] } };
  const enc = await encryptBackupPayload(payload, "MonSuperMotDePasse!");
  assert.equal(enc.app, "plan-alimentaire-seche-encrypted");
  const dec = await decryptBackupPayload(enc, "MonSuperMotDePasse!");
  assert.deepEqual(dec, payload);
  await assert.rejects(() => decryptBackupPayload(enc, "MauvaisMotDePasse!"), /Mot de passe incorrect/);
});

test("demo snapshot contains valid meals, measures and chia recipes", () => {
  const snap = createDemoSnapshot("2026-12-31");
  assert.equal(snap.isDemoMode, true);
  assert.equal(snap.measures.length, 21);
  assert.ok(snap.meals.length >= 50);
  snap.meals.forEach((m, i) => validateMealEntry(m, i));
  snap.measures.forEach((m, i) => validateMeasureEntry(m, i));
  assert.equal(mainBatches.length, 4);
  assert.equal(snackRotations.length, 4);
});

test("computeTargets clamps calories at 1200 kcal floor on extreme deficit", () => {
  const lowProf = {
    configured: true,
    sex: "female",
    age: 45,
    heightCm: 155,
    weightKg: 52,
    targetWeightKg: 48,
    bodyFatPct: null,
    leanMassKg: null,
    useKatch: false,
    activity: 1.2,
    tdeeOverride: 1450,
    trainDays: 2,
    deficitTrain: 600,
    deficitOff: 800,
    protPerKg: 2.0,
    fatPerKg: 0.8
  };
  const res = computeTargets(lowProf, "plateau2");
  assert.equal(res.kcalTrain, 1200);
  assert.equal(res.kcalOff, 1200);
  assert.equal(res.kcalAvg, 1200);
});

test("validateProfile accepts optional musclePct and enforces bounds", () => {
  const base = {
    sex: "male",
    age: 30,
    heightCm: 180,
    weightKg: 82,
    targetWeightKg: 76,
    activity: 1.55,
    trainDays: 3,
    deficitTrain: 350,
    deficitOff: 600,
    protPerKg: 2.0,
    fatPerKg: 0.8
  };
  const withMuscle = validateProfile({ ...base, musclePct: 44.5 }, true);
  assert.equal(withMuscle.musclePct, 44.5);
  assert.equal(getProfileMusclePct(withMuscle), 44.5);

  const withoutMuscle = validateProfile(base, true);
  assert.equal(withoutMuscle.musclePct, null);
  assert.equal(getProfileMusclePct(withoutMuscle), null);

  assert.throws(() => validateProfile({ ...base, musclePct: 120 }, true), /Masse musculaire/);
});

test("evaluatePhaseTimeline suggests transitions across time windows and weight trends", () => {
  const prof = {
    configured: true,
    sex: "male",
    age: 32,
    heightCm: 180,
    weightKg: 86,
    targetWeightKg: 80,
    activity: 1.55,
    trainDays: 3,
    deficitTrain: 375,
    deficitOff: 625,
    protPerKg: 2.0,
    fatPerKg: 0.8,
    startDate: "2026-12-01"
  };

  // Day 10 in s1_s3 -> no suggestion yet, 11 days remaining
  const d10 = evaluatePhaseTimeline({
    profile: prof,
    metaPhase: "s1_s3",
    phaseStartedAt: "2026-12-01",
    measures: [{ date: "2026-12-01", weight: 86 }, { date: "2026-12-11", weight: 85.2 }],
    todayYmd: "2026-12-11"
  });
  assert.equal(d10.suggestion, null);
  assert.equal(d10.daysUntilNext, 11);

  // Day 21 in s1_s3 with flat weight -> recommends plateau1
  const d21Flat = evaluatePhaseTimeline({
    profile: prof,
    metaPhase: "s1_s3",
    phaseStartedAt: "2026-12-01",
    measures: [{ date: "2026-12-08", weight: 84.5 }, { date: "2026-12-22", weight: 84.4 }],
    todayYmd: "2026-12-22"
  });
  assert.equal(d21Flat.suggestion.nextPhase, "plateau1");
  assert.equal(d21Flat.suggestion.urgency, "recommended");

  // Day 21 in s1_s3 with active loss -> info suggestion for plateau1
  const d21Loss = evaluatePhaseTimeline({
    profile: prof,
    metaPhase: "s1_s3",
    phaseStartedAt: "2026-12-01",
    measures: [{ date: "2026-12-08", weight: 85.0 }, { date: "2026-12-22", weight: 83.8 }],
    todayYmd: "2026-12-22"
  });
  assert.equal(d21Loss.suggestion.nextPhase, "plateau1");
  assert.equal(d21Loss.suggestion.urgency, "info");

  // Day 21 in plateau1 (total < 56 d) -> suggests plateau2
  const p1ToP2 = evaluatePhaseTimeline({
    profile: prof,
    metaPhase: "plateau1",
    phaseStartedAt: "2026-12-10",
    measures: [{ date: "2026-12-15", weight: 83.0 }, { date: "2026-12-31", weight: 82.9 }],
    todayYmd: "2026-12-31"
  });
  assert.equal(p1ToP2.suggestion.nextPhase, "plateau2");

  // Day 56 total in plateau1 -> suggests diet_break
  const s8Break = evaluatePhaseTimeline({
    profile: { ...prof, startDate: "2026-11-05" },
    metaPhase: "plateau1",
    phaseStartedAt: "2026-12-20",
    measures: [],
    todayYmd: "2026-12-31"
  });
  assert.equal(s8Break.suggestion.nextPhase, "diet_break");

  // Day 14 in diet_break -> recommends resuming plateau1
  const dbDone = evaluatePhaseTimeline({
    profile: { ...prof, startDate: "2026-11-05" },
    metaPhase: "diet_break",
    phaseStartedAt: "2026-12-17",
    measures: [],
    todayYmd: "2026-12-31"
  });
  assert.equal(dbDone.suggestion.nextPhase, "plateau1");
  assert.equal(dbDone.suggestion.urgency, "recommended");

  // Target weight reached in plateau1 -> recommends reverse
  const goalHit = evaluatePhaseTimeline({
    profile: prof,
    metaPhase: "plateau1",
    phaseStartedAt: "2026-12-20",
    measures: [{ date: "2026-12-31", weight: 80.1 }],
    todayYmd: "2026-12-31"
  });
  assert.equal(goalHit.suggestion.nextPhase, "reverse");
  assert.equal(goalHit.suggestion.urgency, "recommended");

  // Day 7 in reverse -> weekly step reminder
  const revStep = evaluatePhaseTimeline({
    profile: prof,
    metaPhase: "reverse",
    phaseStartedAt: "2026-12-24",
    measures: [{ date: "2026-12-31", weight: 80.0 }],
    todayYmd: "2026-12-31"
  });
  assert.equal(revStep.suggestion.nextPhase, null);
});

test("validateBackupObject accepts optional phaseStartedAt and profile.startDate", () => {
  const snap = createDemoSnapshot("2026-12-31");
  const backup = buildBackupObject(snap);
  const withDates = validateBackupObject(backup);
  assert.equal(withDates.phaseStartedAt, snap.phaseStartedAt);
  assert.equal(withDates.profile.startDate, snap.profile.startDate);

  delete backup.data.phaseStartedAt;
  delete backup.data.profile.startDate;
  const legacy = validateBackupObject(backup);
  assert.equal(legacy.phaseStartedAt, "");
  assert.equal(legacy.profile.startDate, null);
});

test("validateProfile infers configured=true for legacy complete bio profiles", () => {
  const legacy = validateProfile({
    sex: "female",
    age: 29,
    heightCm: 165,
    weightKg: 64,
    targetWeightKg: 59,
    activity: 1.375,
    trainDays: 3,
    deficitTrain: 300,
    deficitOff: 500,
    protPerKg: 1.9,
    fatPerKg: 0.8
  }, false);
  assert.equal(legacy.configured, true);
});

test("computeFoodMacros supports perServing and gramsPerUnit modes", () => {
  const item = { kcal100: 200, prot100: 10, fat100: 5, carb100: 25 };
  const byGrams = computeFoodMacros(item, { id: "portion", gramsPerUnit: 40, metricUnit: "g", isMetric: false }, 2);
  assert.equal(byGrams.kcal, 160);
  assert.equal(byGrams.prot, 8);
  assert.equal(byGrams.equivMetric, "80 g");

  const byServing = computeFoodMacros(
    item,
    { id: "portion", gramsPerUnit: null, perServing: { kcal: 95, p: 4.5, l: 2, g: 12 }, metricUnit: "g", isMetric: false },
    2
  );
  assert.equal(byServing.kcal, 190);
  assert.equal(byServing.prot, 9);
  assert.equal(byServing.equivMetric, null);
});

test("pushEncryptedGist and pullEncryptedGist handle truncated raw_url payloads", async () => {
  const origFetch = globalThis.fetch;
  const fakeGistId = "abcdef0123456789abcdef0123456789";
  let storedContent = "";
  const backup = buildBackupObject(createDemoSnapshot("2026-12-31"));

  globalThis.fetch = async (url, opts = {}) => {
    if (url === "https://api.github.com/gists" && opts.method === "POST") {
      const parsed = JSON.parse(opts.body);
      storedContent = parsed.files["suivi_poids_encrypted.json"].content;
      return new Response(JSON.stringify({ id: fakeGistId, updated_at: "2026-12-31T00:00:00Z" }), { status: 201 });
    }
    if (url === `https://api.github.com/gists/${fakeGistId}`) {
      return new Response(JSON.stringify({
        files: {
          "suivi_poids_encrypted.json": {
            truncated: true,
            raw_url: "https://gist.githubusercontent.com/mock/raw/file.json",
            content: "{}"
          }
        }
      }), { status: 200 });
    }
    if (url === "https://gist.githubusercontent.com/mock/raw/file.json") {
      return new Response(storedContent, { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  };

  try {
    const pushed = await pushEncryptedGist({
      token: "test_token_placeholder",
      gistId: "",
      passphrase: "PassphraseLongue123!",
      backupObj: backup
    });
    assert.equal(pushed.gistId, fakeGistId);
    assert.ok(storedContent.includes("AES-GCM-256"));

    const pulled = await pullEncryptedGist({
      token: "test_token_placeholder",
      gistId: fakeGistId,
      passphrase: "PassphraseLongue123!"
    });
    assert.equal(pulled.version, 2);
    assert.equal(pulled.data.measures.length, backup.data.measures.length);
  } finally {
    globalThis.fetch = origFetch;
  }
});

function createStorageAndIdbMocks() {
  const store = new Map();
  const setCalls = [];
  const removeCalls = [];
  const localStorageMock = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      const str = String(v);
      store.set(k, str);
      setCalls.push({ key: k, value: str, bytes: Buffer.byteLength(str, "utf8") });
    },
    removeItem: (k) => {
      store.delete(k);
      removeCalls.push(k);
    },
    clear: () => store.clear()
  };

  const idbData = new Map();
  const idbStats = {
    openCount: 0,
    closeCount: 0,
    putCount: 0,
    deleteCount: 0,
    lastDb: null,
    failNextTx: false
  };

  const indexedDBMock = {
    open: () => {
      idbStats.openCount++;
      const req = {};
      queueMicrotask(() => {
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => {},
          onclose: null,
          onversionchange: null,
          close: () => {
            idbStats.closeCount++;
          },
          transaction: () => {
            if (idbStats.failNextTx) {
              idbStats.failNextTx = false;
              throw new Error("Simulated stale IDB connection");
            }
            const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
            tx.objectStore = () => ({
              put: (val, key) => {
                idbStats.putCount++;
                idbData.set(key, structuredClone(val));
                queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
              },
              get: (key) => {
                const getReq = { result: idbData.get(key), onsuccess: null, onerror: null };
                queueMicrotask(() => { if (getReq.onsuccess) getReq.onsuccess(); });
                return getReq;
              },
              delete: (key) => {
                idbStats.deleteCount++;
                idbData.delete(key);
                queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
              }
            });
            return tx;
          }
        };
        idbStats.lastDb = db;
        req.result = db;
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    }
  };

  return { store, setCalls, removeCalls, localStorageMock, idbData, idbStats, indexedDBMock };
}

function makeSampleState(overrides = {}) {
  const demo = createDemoSnapshot("2026-12-30");
  return {
    profile: demo.profile,
    dayType: demo.dayType,
    metaPhase: demo.metaPhase,
    phaseStartedAt: demo.phaseStartedAt,
    rotationIdx: demo.rotationIdx,
    meals: demo.meals,
    measures: demo.measures,
    checkedSteps: { ...demo.checkedSteps },
    savedFoods: demo.savedFoods,
    lastBackupIso: "2026-12-30T10:00:00.000Z",
    isDemoMode: false,
    ...overrides
  };
}

test("persistStateKeys writes only requested keys and persistStateKeys(state) falls back to all 11 keys", async () => {
  const origLS = globalThis.localStorage;
  const origIDB = globalThis.indexedDB;
  const mocks = createStorageAndIdbMocks();
  globalThis.localStorage = mocks.localStorageMock;
  globalThis.indexedDB = mocks.indexedDBMock;

  try {
    const state = makeSampleState({ checkedSteps: { s1: true } });
    persistStateKeys(state, ["checkedSteps"]);

    assert.equal(mocks.setCalls.length, 1);
    assert.equal(mocks.setCalls[0].key, STORAGE_KEYS.checkedSteps);
    assert.equal(mocks.removeCalls.length, 0);
    assert.equal(mocks.store.size, 1);

    mocks.setCalls.length = 0;
    mocks.removeCalls.length = 0;

    // Omitting keys falls back to writing/removing all 11 persisted keys
    persistStateKeys(state);
    const touched = new Set([
      ...mocks.setCalls.map(c => c.key),
      ...mocks.removeCalls
    ]);
    assert.equal(touched.size, 11);
    assert.ok(touched.has(STORAGE_KEYS.profile));
    assert.ok(touched.has(STORAGE_KEYS.checkedSteps));
    assert.ok(touched.has(STORAGE_KEYS.demoMode));
    assert.ok(touched.has(STORAGE_KEYS.lastBackup));

    cancelPendingIdbSync();
  } finally {
    cancelPendingIdbSync();
    globalThis.localStorage = origLS;
    globalThis.indexedDB = origIDB;
  }
});

test("15-checkbox burst writes 15 localStorage updates and coalesces into 1 IDB put on a reused connection", async () => {
  const origLS = globalThis.localStorage;
  const origIDB = globalThis.indexedDB;
  const mocks = createStorageAndIdbMocks();
  globalThis.localStorage = mocks.localStorageMock;
  globalThis.indexedDB = mocks.indexedDBMock;

  try {
    const state = makeSampleState({ checkedSteps: {} });
    for (let i = 1; i <= 15; i++) {
      state.checkedSteps[`step_${i}`] = true;
      persistStateKeys(state, ["checkedSteps"]);
    }

    assert.equal(mocks.setCalls.length, 15);
    assert.ok(mocks.setCalls.every(c => c.key === STORAGE_KEYS.checkedSteps));
    // Debounced: no IDB write should have fired yet synchronously
    assert.equal(mocks.idbStats.openCount, 0);
    assert.equal(mocks.idbStats.putCount, 0);

    await new Promise(r => setTimeout(r, IDB_SYNC_DEBOUNCE_MS + 60));

    assert.equal(mocks.idbStats.openCount, 1);
    assert.equal(mocks.idbStats.putCount, 1);
    assert.equal(mocks.idbStats.closeCount, 0);
    assert.equal(Object.keys(mocks.idbData.get("snapshot_v1").checkedSteps).length, 15);

    // Subsequent write reuses the cached IDBDatabase connection without re-opening
    state.checkedSteps.step_16 = true;
    persistStateKeys(state, ["checkedSteps"]);
    const flushed = await flushPendingIdbSync();
    assert.equal(flushed, true);
    assert.equal(mocks.idbStats.openCount, 1);
    assert.equal(mocks.idbStats.putCount, 2);
    assert.equal(mocks.idbData.get("snapshot_v1").checkedSteps.step_16, true);
  } finally {
    cancelPendingIdbSync();
    globalThis.localStorage = origLS;
    globalThis.indexedDB = origIDB;
  }
});

test("flushPendingIdbSync flushes immediately and clearIdbMirror cancels pending writes", async () => {
  const origLS = globalThis.localStorage;
  const origIDB = globalThis.indexedDB;
  const mocks = createStorageAndIdbMocks();
  globalThis.localStorage = mocks.localStorageMock;
  globalThis.indexedDB = mocks.indexedDBMock;

  try {
    const state = makeSampleState({ dayType: "train" });
    persistStateKeys(state, ["dayType"]);
    assert.equal(mocks.idbStats.putCount, 0);

    // Immediate flush (used by visibilitychange hidden & pagehide)
    const flushed = await flushPendingIdbSync();
    assert.equal(flushed, true);
    assert.equal(mocks.idbStats.putCount, 1);
    assert.equal(mocks.idbData.get("snapshot_v1").dayType, "train");

    // Calling flush again with nothing pending is a no-op
    assert.equal(await flushPendingIdbSync(), false);
    assert.equal(mocks.idbStats.putCount, 1);

    // Schedule another write, then wipe with clearIdbMirror before debounce elapses
    state.dayType = "off";
    persistStateKeys(state, ["dayType"]);
    const cleared = await clearIdbMirror();
    assert.equal(cleared, true);
    assert.equal(mocks.idbData.has("snapshot_v1"), false);

    // Wait past debounce window to ensure cancelled write does NOT resurrect snapshot_v1
    await new Promise(r => setTimeout(r, IDB_SYNC_DEBOUNCE_MS + 60));
    assert.equal(mocks.idbStats.putCount, 1);
    assert.equal(mocks.idbData.has("snapshot_v1"), false);
  } finally {
    cancelPendingIdbSync();
    globalThis.localStorage = origLS;
    globalThis.indexedDB = origIDB;
  }
});

test("demo mode never writes to IDB, secrets are excluded, and IDB handle resets on close/versionchange/error", async () => {
  const origLS = globalThis.localStorage;
  const origIDB = globalThis.indexedDB;
  const mocks = createStorageAndIdbMocks();
  globalThis.localStorage = mocks.localStorageMock;
  globalThis.indexedDB = mocks.indexedDBMock;

  try {
    const demoState = makeSampleState({ isDemoMode: true, gistToken: "secret_token" });
    persistAllState(demoState);
    assert.equal(await flushPendingIdbSync(), false);
    assert.equal(mocks.idbStats.openCount, 0);
    assert.equal(mocks.idbStats.putCount, 0);

    // Real state write opens connection once and excludes secrets
    const realState = makeSampleState({ isDemoMode: false, gistToken: "secret_token" });
    persistStateKeys(realState, ["dayType"]);
    await flushPendingIdbSync();
    assert.equal(mocks.idbStats.openCount, 1);
    assert.equal("gistToken" in mocks.idbData.get("snapshot_v1"), false);

    // Simulate browser closing the connection via onclose -> next write re-opens
    mocks.idbStats.lastDb.onclose();
    await syncStateToIdb(mocks.idbData.get("snapshot_v1"));
    assert.equal(mocks.idbStats.openCount, 2);

    // Simulate onversionchange -> closes and clears cached handle -> next write re-opens
    mocks.idbStats.lastDb.onversionchange();
    assert.equal(mocks.idbStats.closeCount, 1);
    await syncStateToIdb(mocks.idbData.get("snapshot_v1"));
    assert.equal(mocks.idbStats.openCount, 3);

    // Simulate transaction error on cached handle -> clears cache and retries once
    mocks.idbStats.failNextTx = true;
    const ok = await syncStateToIdb(mocks.idbData.get("snapshot_v1"));
    assert.equal(ok, true);
    assert.equal(mocks.idbStats.openCount, 4);
  } finally {
    cancelPendingIdbSync();
    globalThis.localStorage = origLS;
    globalThis.indexedDB = origIDB;
  }
});
