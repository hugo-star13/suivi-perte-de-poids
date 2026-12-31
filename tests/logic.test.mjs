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
  getAllWipeKeys,
  persistAllState,
  hydrateFromIdbIfEmpty,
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

function createMockLocalStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  const ops = [];
  return {
    store,
    ops,
    api: {
      getItem(key) {
        return store.has(key) ? store.get(key) : null;
      },
      setItem(key, value) {
        const strVal = String(value);
        ops.push({ type: "set", key, value: strVal });
        store.set(key, strVal);
      },
      removeItem(key) {
        ops.push({ type: "remove", key });
        store.delete(key);
      }
    }
  };
}

function createMockIndexedDB({ initialSnapshot = null, onBeforeGetResolve = null } = {}) {
  const kv = new Map();
  if (initialSnapshot !== null) kv.set("snapshot_v1", initialSnapshot);
  const puts = [];
  const api = {
    open() {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      const db = {
        objectStoreNames: { contains: () => true },
        createObjectStore() {},
        close() {},
        transaction() {
          const tx = {
            oncomplete: null,
            onerror: null,
            error: null,
            objectStore() {
              return {
                put(value, key) {
                  puts.push({ key, value });
                  kv.set(key, value);
                  queueMicrotask(() => {
                    if (typeof tx.oncomplete === "function") tx.oncomplete();
                  });
                },
                get(key) {
                  const getReq = { result: undefined, error: null, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    if (typeof onBeforeGetResolve === "function") onBeforeGetResolve();
                    getReq.result = kv.has(key) ? kv.get(key) : undefined;
                    if (typeof getReq.onsuccess === "function") getReq.onsuccess();
                  });
                  return getReq;
                }
              };
            }
          };
          return tx;
        }
      };
      queueMicrotask(() => {
        req.result = db;
        if (typeof req.onsuccess === "function") req.onsuccess();
      });
      return req;
    }
  };
  return { kv, puts, api };
}

test("getAllWipeKeys derives a fresh copy of all STORAGE_KEYS values in order", () => {
  const keys = getAllWipeKeys();
  assert.deepEqual(keys, Object.values(STORAGE_KEYS));
  assert.equal(keys.length, 16);
  keys.push("extra_key");
  assert.deepEqual(getAllWipeKeys(), Object.values(STORAGE_KEYS));
});

test("persistAllState writes and removes expected keys and mirrors non-demo state to IDB", async () => {
  const origLS = globalThis.localStorage;
  const origIDB = globalThis.indexedDB;
  const ls = createMockLocalStorage();
  const idb = createMockIndexedDB();
  globalThis.localStorage = ls.api;
  globalThis.indexedDB = idb.api;

  try {
    const baseState = {
      profile: { ...DEFAULT_PROFILE, configured: true, age: 30, heightCm: 178, weightKg: 82, targetWeightKg: 76 },
      dayType: "train",
      metaPhase: "plateau1",
      phaseStartedAt: "2026-12-01",
      rotationIdx: 2,
      meals: [{ id: "ml_1", date: "2026-12-01", name: "Déjeuner", kcal: 600, p: 45, l: 15, g: 65, source: "plan" }],
      measures: [{ id: "m_1", date: "2026-12-01", weight: 82, fat: 20, muscle: 42, lean: 65.6, water: 58 }],
      checkedSteps: { lot1_s1: true },
      savedFoods: [{ code: "123", name: "Yaourt", brand: "", kcal100: 60, prot100: 5, fat100: 1, carb100: 6 }],
      isDemoMode: false,
      lastBackupIso: "2026-12-01T10:00:00Z"
    };

    persistAllState(baseState);
    await new Promise(resolve => setTimeout(resolve, 10));

    assert.equal(ls.store.get(STORAGE_KEYS.profile), JSON.stringify(baseState.profile));
    assert.equal(ls.store.get(STORAGE_KEYS.dayType), "train");
    assert.equal(ls.store.get(STORAGE_KEYS.metaPhase), "plateau1");
    assert.equal(ls.store.get(STORAGE_KEYS.phaseStartedAt), "2026-12-01");
    assert.equal(ls.store.get(STORAGE_KEYS.rotation), "2");
    assert.equal(ls.store.get(STORAGE_KEYS.meals), JSON.stringify(baseState.meals));
    assert.equal(ls.store.get(STORAGE_KEYS.measures), JSON.stringify(baseState.measures));
    assert.equal(ls.store.get(STORAGE_KEYS.checkedSteps), JSON.stringify(baseState.checkedSteps));
    assert.equal(ls.store.get(STORAGE_KEYS.savedFoods), JSON.stringify(baseState.savedFoods));
    assert.equal(ls.store.get(STORAGE_KEYS.lastBackup), "2026-12-01T10:00:00Z");
    assert.equal(ls.store.has(STORAGE_KEYS.demoMode), false);
    assert.equal(idb.puts.length, 1);
    assert.equal("gistToken" in idb.puts[0].value, false);

    // Demo mode with invalid phaseStartedAt and empty lastBackupIso removes both and skips IDB sync
    ls.ops.length = 0;
    persistAllState({
      ...baseState,
      phaseStartedAt: "2026-02-30",
      lastBackupIso: "",
      isDemoMode: true
    });
    await new Promise(resolve => setTimeout(resolve, 10));

    assert.equal(ls.store.has(STORAGE_KEYS.phaseStartedAt), false);
    assert.equal(ls.store.has(STORAGE_KEYS.lastBackup), false);
    assert.equal(ls.store.get(STORAGE_KEYS.demoMode), "1");
    assert.equal(idb.puts.length, 1);
    assert.deepEqual(
      ls.ops.filter(o => o.type === "remove").map(o => o.key),
      [STORAGE_KEYS.phaseStartedAt, STORAGE_KEYS.lastBackup]
    );
  } finally {
    globalThis.localStorage = origLS;
    globalThis.indexedDB = origIDB;
  }
});

test("hydrateFromIdbIfEmpty restores 10 core keys, preserves empty lastBackup, skips demoMode/IDB, and guards startup race", async () => {
  const origLS = globalThis.localStorage;
  const origIDB = globalThis.indexedDB;

  try {
    const demoSnap = createDemoSnapshot("2026-12-01");
    const snapWithBackup = {
      profile: demoSnap.profile,
      dayType: "off",
      metaPhase: "plateau1",
      phaseStartedAt: "2026-12-01",
      rotationIdx: 3,
      meals: demoSnap.meals.slice(0, 2),
      measures: demoSnap.measures.slice(0, 2),
      checkedSteps: { s1: true },
      savedFoods: demoSnap.savedFoods.slice(0, 1),
      lastBackupIso: "2026-12-01T12:00:00Z"
    };

    // 1. Hydrate with valid phaseStartedAt and lastBackupIso
    const ls1 = createMockLocalStorage();
    const idb1 = createMockIndexedDB({ initialSnapshot: snapWithBackup });
    globalThis.localStorage = ls1.api;
    globalThis.indexedDB = idb1.api;

    const hydrated1 = await hydrateFromIdbIfEmpty();
    assert.equal(hydrated1, true);
    assert.equal(ls1.store.get(STORAGE_KEYS.dayType), "off");
    assert.equal(ls1.store.get(STORAGE_KEYS.metaPhase), "plateau1");
    assert.equal(ls1.store.get(STORAGE_KEYS.phaseStartedAt), "2026-12-01");
    assert.equal(ls1.store.get(STORAGE_KEYS.rotation), "3");
    assert.equal(ls1.store.get(STORAGE_KEYS.lastBackup), "2026-12-01T12:00:00Z");
    assert.equal(ls1.store.has(STORAGE_KEYS.demoMode), false);
    assert.equal(idb1.puts.length, 0);
    assert.deepEqual(
      ls1.ops.map(o => o.key),
      [
        STORAGE_KEYS.profile,
        STORAGE_KEYS.dayType,
        STORAGE_KEYS.metaPhase,
        STORAGE_KEYS.phaseStartedAt,
        STORAGE_KEYS.rotation,
        STORAGE_KEYS.meals,
        STORAGE_KEYS.measures,
        STORAGE_KEYS.checkedSteps,
        STORAGE_KEYS.savedFoods,
        STORAGE_KEYS.lastBackup
      ]
    );

    // 2. Hydrate with empty phaseStartedAt and empty lastBackupIso: removes phaseStartedAt, does NOT remove lastBackup
    const ls2 = createMockLocalStorage({
      [STORAGE_KEYS.phaseStartedAt]: "2026-11-15",
      [STORAGE_KEYS.lastBackup]: "2026-11-20T00:00:00Z"
    });
    const idb2 = createMockIndexedDB({
      initialSnapshot: { ...snapWithBackup, phaseStartedAt: "", lastBackupIso: "" }
    });
    globalThis.localStorage = ls2.api;
    globalThis.indexedDB = idb2.api;

    const hydrated2 = await hydrateFromIdbIfEmpty();
    assert.equal(hydrated2, true);
    assert.equal(ls2.store.has(STORAGE_KEYS.phaseStartedAt), false);
    assert.equal(ls2.store.get(STORAGE_KEYS.lastBackup), "2026-11-20T00:00:00Z");
    assert.equal(ls2.ops.some(o => o.type === "remove" && o.key === STORAGE_KEYS.lastBackup), false);
    assert.equal(ls2.store.has(STORAGE_KEYS.demoMode), false);
    assert.equal(idb2.puts.length, 0);

    // 3. Startup race guard: localStorage becomes non-empty while IDB read is in flight
    const ls3 = createMockLocalStorage();
    const idb3 = createMockIndexedDB({
      initialSnapshot: snapWithBackup,
      onBeforeGetResolve: () => {
        ls3.store.set(STORAGE_KEYS.dayType, "train");
      }
    });
    globalThis.localStorage = ls3.api;
    globalThis.indexedDB = idb3.api;

    const hydrated3 = await hydrateFromIdbIfEmpty();
    assert.equal(hydrated3, false);
    assert.equal(ls3.store.get(STORAGE_KEYS.dayType), "train");
    assert.equal(ls3.ops.length, 0);
  } finally {
    globalThis.localStorage = origLS;
    globalThis.indexedDB = origIDB;
  }
});
