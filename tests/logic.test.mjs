import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  DEFAULT_PROFILE,
  MAX_MEAL_NAME_LEN,
  MAX_ENTRY_ID_LEN,
  MEAL_SLOTS,
  MEAL_SLOT_ORDER,
  normalizeMealSlot,
  validateProfile,
  validateMealEntry,
  validateMeasureEntry,
  updateMealEntry,
  updateMeasureEntry,
  cloneMealEntry,
  cloneMealsForDate,
  getProfileMusclePct,
  computeWeightTrendSeries,
  computeWeightTrendSummary,
  evaluatePhaseTimeline,
  computeTargets,
  clampMealName,
  getTargetForDate,
  isWeighInDue
} from "../js/calculator.js";
import {
  mainBatches,
  BATCH_SLOTS,
  getActiveMenuRotation,
  getBatchDishes,
  normalizeBatchSelection,
  estimateBatchMinutes,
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
  normalizeSavedFood,
  upsertSavedFood,
  toggleFavoriteFood,
  MAX_SAVED_FOODS,
  MAX_FOOD_NAME_LEN,
  MAX_FOOD_BRAND_LEN,
  MAX_FOOD_CODE_LEN,
  MAX_FOOD_UNIT_LABEL_LEN,
  MAX_FOOD_UNITS
} from "../js/off.js";
import {
  STORAGE_KEYS,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_MEALS,
  MAX_BACKUP_MEASURES,
  MAX_BACKUP_CHECKED_STEPS,
  MAX_BACKUP_SAVED_FOODS,
  getUtf8ByteLength,
  QUARANTINE_PREFIX,
  IDB_SYNC_DEBOUNCE_MS,
  persistStateKeys,
  flushPendingIdbSync,
  cancelPendingIdbSync,
  clearIdbMirror,
  syncStateToIdb,
  buildBackupObject,
  validateBackupObject,
  shouldRemindBackup,
  safeStorageGetJson,
  loadInitialMeals,
  loadInitialDayType,
  getRejectedEntries,
  archiveIdbMirror,
  readSafetyCopy,
  persistAllState,
  getQuarantinedEntries,
  hasQuarantinedKeys,
  isKeyQuarantined,
  buildQuarantineExportObject,
  clearQuarantinedKeys,
  resetQuarantineState
} from "../js/storage.js";
import {
  MAX_CALORIE_CHART_BARS,
  renderCalorieReport,
  renderWeightChart
} from "../js/charts.js";
import { addDaysYmd, getTodayYmd } from "../js/utils.js";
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
  assert.equal(base.train.kcal, 2625);
  assert.equal(base.off.kcal, 2375);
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

test("batch selection keeps only the chosen dishes with their lot multiplier", () => {
  const rot = getActiveMenuRotation(0);
  const all = getBatchDishes(rot, BATCH_SLOTS.map(s => s.id));
  assert.deepEqual(all.map(d => d.mult), [3, 3, 4, 4, 7, 7]);
  assert.equal(all[3].recipe, rot.ordered[1].dinner);
  assert.equal(all[4].recipe, rot.breakfast);

  const one = getBatchDishes(rot, ["b_lunch"]);
  assert.equal(one.length, 1);
  assert.equal(one[0].recipe, rot.ordered[1].lunch);
  assert.equal(one[0].mult, 4);

  assert.equal(estimateBatchMinutes([]), 0);
  assert.ok(estimateBatchMinutes(one) < estimateBatchMinutes(all));
  assert.ok(estimateBatchMinutes(getBatchDishes(rot, ["snack"])) >= 5);
});

test("batch selection is sanitized and survives a backup round-trip", () => {
  assert.equal(normalizeBatchSelection(null), null);
  assert.equal(normalizeBatchSelection([]), null);
  assert.equal(normalizeBatchSelection(["nope", 3]), null);
  assert.deepEqual(normalizeBatchSelection(["snack", "x", "a_lunch", "a_lunch"]), ["a_lunch", "snack"]);

  const backup = buildBackupObject(makeSampleState({ batchSelection: ["a_dinner"] }));
  assert.deepEqual(validateBackupObject(JSON.parse(JSON.stringify(backup))).batchSelection, ["a_dinner"]);
  delete backup.data.batchSelection;
  assert.equal(validateBackupObject(backup).batchSelection, null);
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
  assert.equal(res.train.kcal, 1200);
  assert.equal(res.off.kcal, 1200);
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

test("validateProfile attaches fieldId to thrown Error instances", () => {
  const validBase = {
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

  assert.throws(
    () => validateProfile({ ...validBase, age: null }, true),
    (err) => err instanceof Error && err.fieldId === "pAge" && /Âge requis/.test(err.message)
  );
  assert.throws(
    () => validateProfile({ ...validBase, heightCm: 99 }, true),
    (err) => err instanceof Error && err.fieldId === "pHeight"
  );
  assert.throws(
    () => validateProfile({ ...validBase, leanMassKg: 90 }, true),
    (err) => err instanceof Error && err.fieldId === "pLeanMass"
  );
  assert.throws(
    () => validateProfile({ ...validBase, protPerKg: 5 }, true),
    (err) => err instanceof Error && err.fieldId === "pProtPerKg"
  );
  assert.throws(
    () => validateProfile({ ...validBase, startDate: "2026-02-31" }, true),
    (err) => err instanceof Error && err.fieldId === "pStartDate"
  );
});

test("vendored barcode-detector ponyfill exports BarcodeDetector and setZXingModuleOverrides", async () => {
  const mod = await import("../js/vendor/barcode-detector/pure.js");
  assert.equal(typeof mod.BarcodeDetector, "function");
  assert.equal(typeof mod.setZXingModuleOverrides, "function");
  const formats = await mod.BarcodeDetector.getSupportedFormats();
  assert.ok(Array.isArray(formats) && formats.includes("ean_13"));
});

test("scanner releases camera stream and falls back to manual EAN when local WASM init fails", async () => {
  const { createBarcodeScannerController } = await import("../js/scanner.js");
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origNavigator = globalThis.navigator;
  const origHTMLElement = globalThis.HTMLElement;
  const origFetch = globalThis.fetch;

  const requestedUrls = [];
  let trackStopped = false;
  let videoPaused = false;

  const fakeStream = {
    getTracks: () => [{ stop: () => { trackStopped = true; } }]
  };
  const modalEl = {
    classList: {
      hidden: true,
      add(c) { if (c === "hidden") this.hidden = true; },
      remove(c) { if (c === "hidden") this.hidden = false; },
      contains(c) { return c === "hidden" ? this.hidden : false; }
    },
    contains: () => false
  };
  const videoEl = {
    srcObject: null,
    readyState: 0,
    play: async () => {},
    pause: () => { videoPaused = true; }
  };
  const statusEl = { textContent: "" };
  const closeBtnEl = { focus: () => {} };

  globalThis.HTMLElement = class {};
  globalThis.window = { isSecureContext: true };
  globalThis.document = { activeElement: null, contains: () => false };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async () => fakeStream
      }
    }
  });
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    throw new Error("Simulated WASM fetch failure");
  };

  try {
    const ctrl = createBarcodeScannerController({
      modalEl,
      videoEl,
      statusEl,
      closeBtnEl,
      triggerBtnEl: { focus: () => {} }
    });
    await ctrl.open();
    assert.equal(trackStopped, true, "expected camera track to be stopped on WASM init failure");
    assert.equal(videoPaused, true, "expected video to be paused on WASM init failure");
    assert.equal(videoEl.srcObject, null, "expected video.srcObject to be cleared");
    assert.match(statusEl.textContent, /Saisissez le code EAN manuellement/);
    assert.equal(
      requestedUrls.some((u) => /jsdelivr\.net/i.test(u)),
      false,
      `unexpected external CDN request: ${requestedUrls.join(", ")}`
    );
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: origNavigator });
    globalThis.HTMLElement = origHTMLElement;
    globalThis.fetch = origFetch;
  }
});

test("validateBackupObject enforces collection bounds including 6 MB synthetic payload", () => {
  const meals20000 = Array.from({ length: 20000 }, (_, i) => ({
    id: `ml_${i}`,
    date: "2026-12-01",
    name: `Repas ${i}`,
    kcal: 500,
    p: 30,
    l: 15,
    g: 50,
    source: "plan"
  }));
  const measures5000 = Array.from({ length: 5000 }, (_, i) => ({
    id: `m_${i}`,
    date: "2026-12-01",
    weight: 80
  }));
  const steps50000 = {};
  for (let i = 0; i < 50000; i++) steps50000[`step_${i}`] = true;
  const foods500 = Array.from({ length: 500 }, (_, i) => ({
    code: `ean_${i}`,
    name: `Food ${i}`,
    brand: "Brand",
    kcal100: 150,
    prot100: 10,
    fat100: 5,
    carb100: 20,
    units: [{ id: "g", label: "g", gramsPerUnit: 1, metricUnit: "g", defaultQty: 100, isMetric: true }]
  }));

  const oversizedBackup = {
    app: "plan-alimentaire-seche",
    version: 2,
    data: { meals: meals20000, measures: measures5000, checkedSteps: steps50000, savedFoods: foods500 }
  };
  assert.ok(getUtf8ByteLength(JSON.stringify(oversizedBackup)) > MAX_BACKUP_BYTES);
  assert.throws(() => validateBackupObject(oversizedBackup), /Trop de repas/);

  // Individual collection bounds
  const overMeasures = Array.from({ length: MAX_BACKUP_MEASURES + 1 }, (_, i) => ({
    id: `m_${i}`,
    date: "2026-12-01",
    weight: 80
  }));
  assert.throws(
    () => validateBackupObject({ app: "plan-alimentaire-seche", version: 2, data: { meals: [], measures: overMeasures } }),
    /Trop de mesures/
  );

  const overSteps = {};
  for (let i = 0; i <= MAX_BACKUP_CHECKED_STEPS; i++) overSteps[`k_${i}`] = true;
  assert.throws(
    () => validateBackupObject({ app: "plan-alimentaire-seche", version: 2, data: { meals: [], measures: [], checkedSteps: overSteps } }),
    /Trop d'étapes cochées/
  );

  const overFoods = foods500.slice(0, MAX_BACKUP_SAVED_FOODS + 1);
  assert.throws(
    () => validateBackupObject({ app: "plan-alimentaire-seche", version: 2, data: { meals: [], measures: [], savedFoods: overFoods } }),
    /Trop d'aliments enregistrés/
  );
});

test("entry validators and normalizeSavedFood enforce string and unit length caps", () => {
  assert.throws(
    () => validateMealEntry({ name: "a".repeat(MAX_MEAL_NAME_LEN + 1), kcal: 300, date: "2026-12-01" }),
    /Nom trop long/
  );
  assert.throws(
    () => validateMealEntry({ id: "i".repeat(MAX_ENTRY_ID_LEN + 1), name: "Poulet", kcal: 300, date: "2026-12-01" }),
    /Identifiant trop long/
  );
  assert.throws(
    () => validateMeasureEntry({ id: "i".repeat(MAX_ENTRY_ID_LEN + 1), date: "2026-12-01", weight: 80 }),
    /Identifiant trop long/
  );

  const hugeFood = {
    code: "1".repeat(MAX_FOOD_CODE_LEN + 20),
    name: "N".repeat(MAX_FOOD_NAME_LEN + 20),
    brand: "B".repeat(MAX_FOOD_BRAND_LEN + 20),
    kcal100: 120,
    units: Array.from({ length: MAX_FOOD_UNITS + 5 }, (_, i) => ({
      id: `u_${i}`,
      label: "L".repeat(MAX_FOOD_UNIT_LABEL_LEN + 20),
      gramsPerUnit: 10,
      metricUnit: "g",
      defaultQty: 1,
      isMetric: false
    }))
  };

  // Non-strict mode clamps safely
  const clamped = normalizeSavedFood(hugeFood);
  assert.equal(clamped.name.length, MAX_FOOD_NAME_LEN);
  assert.equal(clamped.brand.length, MAX_FOOD_BRAND_LEN);
  assert.equal(clamped.code.length, MAX_FOOD_CODE_LEN);
  assert.equal(clamped.units.length, MAX_FOOD_UNITS);
  assert.equal(clamped.units[0].label.length, MAX_FOOD_UNIT_LABEL_LEN);

  // Strict mode (used in validateBackupObject) throws
  assert.throws(() => normalizeSavedFood(hugeFood, { strict: true }), /Nom d'aliment trop long/);
  assert.throws(
    () => validateBackupObject({
      app: "plan-alimentaire-seche",
      version: 2,
      data: { meals: [], measures: [], savedFoods: [{ ...hugeFood, name: "OK", brand: "OK", code: "123" }] }
    }),
    /Trop d'unités/
  );
});

test("persistAllState reports QuotaExceededError failures via return status", () => {
  const origLocalStorage = globalThis.localStorage;
  const store = new Map();
  let failOnKey = STORAGE_KEYS.checkedSteps;

  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      if (k === failOnKey) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      store.set(k, String(v));
    },
    removeItem: k => { store.delete(k); }
  };

  try {
    const snap = createDemoSnapshot("2026-12-31");
    const failedRes = persistAllState(snap);
    assert.equal(failedRes.ok, false);
    assert.deepEqual(failedRes.failedKeys, [STORAGE_KEYS.checkedSteps]);

    failOnKey = null;
    const okRes = persistAllState(snap);
    assert.equal(okRes.ok, true);
    assert.deepEqual(okRes.failedKeys, []);
  } finally {
    if (origLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLocalStorage;
  }
});

test("renderCalorieReport scales linearly for range=all and bounds SVG size", () => {
  const makeEl = () => ({
    innerHTML: "",
    classList: { add() {}, remove() {} },
    setAttribute() {}
  });
  const makeMeals = count => Array.from({ length: count }, (_, i) => ({
    id: `ml_${i}`,
    date: addDaysYmd("2015-01-01", i),
    name: "Repas",
    kcal: 1800 + (i % 400),
    p: 150,
    l: 60,
    g: 160,
    source: i % 3 === 0 ? "extra" : "plan"
  }));

  const meals1000 = makeMeals(1000);
  const meals4000 = makeMeals(4000);
  const selected1000 = meals1000[meals1000.length - 1].date;
  const selected4000 = meals4000[meals4000.length - 1].date;

  // Warmup
  renderCalorieReport({
    splitWrapEl: makeEl(),
    statsEl: makeEl(),
    legendEl: makeEl(),
    svgEl: makeEl(),
    meals: meals1000,
    profile: DEFAULT_PROFILE,
    dayType: "avg",
    metaPhase: "s1_s3",
    selectedDate: selected1000,
    range: "all"
  });

  const svg1000 = makeEl();
  const t0 = performance.now();
  renderCalorieReport({
    splitWrapEl: makeEl(),
    statsEl: makeEl(),
    legendEl: makeEl(),
    svgEl: svg1000,
    meals: meals1000,
    profile: DEFAULT_PROFILE,
    dayType: "avg",
    metaPhase: "s1_s3",
    selectedDate: selected1000,
    range: "all"
  });
  const dt1000 = performance.now() - t0;

  const svg4000 = makeEl();
  const t1 = performance.now();
  renderCalorieReport({
    splitWrapEl: makeEl(),
    statsEl: makeEl(),
    legendEl: makeEl(),
    svgEl: svg4000,
    meals: meals4000,
    profile: DEFAULT_PROFILE,
    dayType: "avg",
    metaPhase: "s1_s3",
    selectedDate: selected4000,
    range: "all"
  });
  const dt4000 = performance.now() - t1;

  // 4,000 dates should remain fast and linear (well under 150 ms and bounded SVG size)
  assert.ok(dt4000 < 150, `Expected 4000-day render < 150ms, got ${dt4000.toFixed(1)}ms (1000-day: ${dt1000.toFixed(1)}ms)`);
  assert.ok(svg4000.innerHTML.length < 150000, `Expected bounded SVG HTML, got ${svg4000.innerHTML.length} chars`);
  const rectCount = (svg4000.innerHTML.match(/<rect /g) || []).length;
  // At most 2 stacked rects per bucket + 1 selection highlight rect
  assert.ok(rectCount <= MAX_CALORIE_CHART_BARS * 2 + 1, `Expected <= ${MAX_CALORIE_CHART_BARS * 2 + 1} rects, got ${rectCount}`);
  assert.ok(svg4000.innerHTML.includes("<polyline "), "Expected 7-day rolling average polyline");
});

test("computeWeightTrendSeries handles empty, single-point, same-day deduplication and calendar-gap decay", () => {
  assert.deepEqual(computeWeightTrendSeries([]), []);

  const single = computeWeightTrendSeries([{ date: "2026-12-01", weight: 84.2 }]);
  assert.equal(single.length, 1);
  assert.equal(single[0].rawWeight, 84.2);
  assert.equal(single[0].trendWeight, 84.2);
  assert.equal(single[0].count, 1);

  // Multiple weigh-ins on the same date are aggregated into one daily mean
  const deduped = computeWeightTrendSeries([
    { date: "2026-12-01", weight: 85.0 },
    { date: "2026-12-01", weight: 84.0 },
    { date: "2026-12-02", weight: 83.5 }
  ]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].rawWeight, 84.5);
  assert.equal(deduped[0].trendWeight, 84.5);
  assert.equal(deduped[0].count, 2);
  // 1-day step with alpha=0.1: 84.5 + 0.1 * (83.5 - 84.5) = 84.4
  assert.equal(deduped[1].trendWeight, 84.4);

  // Calendar-gap decay: a 10-day gap applies a larger effective alpha than a 1-day gap
  const oneDayGap = computeWeightTrendSeries([
    { date: "2026-12-01", weight: 85.0 },
    { date: "2026-12-02", weight: 83.0 }
  ]);
  const tenDayGap = computeWeightTrendSeries([
    { date: "2026-12-01", weight: 85.0 },
    { date: "2026-12-11", weight: 83.0 }
  ]);
  const expectedTenDay = Number((85.0 + (1 - Math.pow(0.9, 10)) * (83.0 - 85.0)).toFixed(4));
  assert.equal(tenDayGap[1].trendWeight, expectedTenDay);
  assert.ok(tenDayGap[1].trendWeight < oneDayGap[1].trendWeight);
});

test("computeWeightTrendSummary computes weekly rate when >= 7 days exist and degrades cleanly otherwise", () => {
  assert.equal(computeWeightTrendSummary([]), null);

  const shortSpan = computeWeightTrendSummary([
    { date: "2026-12-01", weight: 85.0 },
    { date: "2026-12-05", weight: 84.4 }
  ]);
  assert.equal(shortSpan.weeklyRateKg, null);
  assert.equal(shortSpan.latestRawWeight, 84.4);

  const steady = [];
  for (let d = 0; d <= 14; d++) {
    const day = String(d + 1).padStart(2, "0");
    steady.push({ date: `2026-12-${day}`, weight: Number((85.0 - d * 0.1).toFixed(1)) });
  }
  const summary = computeWeightTrendSummary(steady);
  assert.ok(summary.weeklyRateKg !== null && summary.weeklyRateKg < -0.3);
  assert.equal(summary.trendSpanDays, 14);
});

test("evaluatePhaseTimeline ignores isolated +1.2 kg water spike on day 21", () => {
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

  // 21 days of steady fat loss (~0.1 kg/day), followed by a +1.2 kg water spike on day 21
  const measures = [];
  for (let d = 0; d < 21; d++) {
    const day = String(d + 1).padStart(2, "0");
    const baseWeight = 86.0 - d * 0.1;
    const weight = d === 20 ? Number((baseWeight + 1.2).toFixed(1)) : Number(baseWeight.toFixed(1));
    measures.push({ date: `2026-12-${day}`, weight });
  }

  const evalRes = evaluatePhaseTimeline({
    profile: prof,
    metaPhase: "s1_s3",
    phaseStartedAt: "2026-12-01",
    measures,
    todayYmd: "2026-12-22"
  });
  assert.equal(evalRes.isPlateau, false);
  assert.ok(evalRes.trendKg <= -0.5, `expected negative EWMA trend despite spike, got ${evalRes.trendKg}`);
  assert.equal(evalRes.suggestion.nextPhase, "plateau1");
  assert.equal(evalRes.suggestion.urgency, "info");
});

test("renderWeightChart uses proportional calendar spacing, preserves EWMA across range slices, and handles 0/1-point ranges", () => {
  const makeMockEl = () => {
    const classes = new Set();
    const attrs = {};
    return {
      innerHTML: "",
      attrs,
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => { attrs[k] = String(v); }
    };
  };

  const prof = { targetWeightKg: 78 };

  // 1-day gap followed by 10-day gap -> proportional horizontal spacing (10x)
  const svgEl = makeMockEl();
  const legendEl = makeMockEl();
  renderWeightChart({
    svgEl,
    legendEl,
    measures: [
      { date: "2026-12-01", weight: 85.0 },
      { date: "2026-12-02", weight: 84.8 },
      { date: "2026-12-12", weight: 83.5 }
    ],
    profile: prof,
    selectedMetrics: new Set(["weight"]),
    range: "all"
  });
  const cxMatches = [...svgEl.innerHTML.matchAll(/data-series="weight-raw"[^>]*cx="([0-9.]+)"/g)].map(m => Number(m[1]));
  assert.equal(cxMatches.length, 3);
  const gap1 = cxMatches[1] - cxMatches[0];
  const gap10 = cxMatches[2] - cxMatches[1];
  assert.ok(Math.abs((gap10 / gap1) - 10) < 0.05, `expected 10:1 spacing ratio, got ${gap10 / gap1}`);
  assert.ok(svgEl.innerHTML.includes('data-series="weight-trend"'));
  assert.ok(legendEl.innerHTML.includes("Tendance EWMA"));

  // Slicing to 7d preserves EWMA calculated from full history (does not reset to raw weight at left edge)
  const fullMeasures = [];
  for (let d = 0; d < 20; d++) {
    const day = String(d + 1).padStart(2, "0");
    const w = d === 13 ? 85.0 : Number((86.0 - d * 0.1).toFixed(1));
    fullMeasures.push({ date: `2026-12-${day}`, weight: w });
  }
  const expectedFullTrend = computeWeightTrendSeries(fullMeasures);
  const leftEdgeDate = "2026-12-14"; // 7d window ending 2026-12-20 starts 2026-12-14 (idx 13, raw=85.0)
  const expectedLeftTrend = expectedFullTrend.find(p => p.date === leftEdgeDate);
  assert.notEqual(expectedLeftTrend.trendWeight, expectedLeftTrend.rawWeight);

  const svg7d = makeMockEl();
  const leg7d = makeMockEl();
  renderWeightChart({
    svgEl: svg7d,
    legendEl: leg7d,
    measures: fullMeasures,
    profile: prof,
    selectedMetrics: new Set(["weight"]),
    range: "7d"
  });
  assert.ok(svg7d.innerHTML.includes(`Tendance EWMA : ${expectedLeftTrend.trendWeight.toFixed(1).replace(".", ",")}`) ||
            svg7d.innerHTML.includes(`Tendance EWMA : ${expectedLeftTrend.trendWeight.toFixed(1)}`));

  // 0 and 1 weigh-in in selected range show clear French empty-state message
  const svgEmpty = makeMockEl();
  renderWeightChart({
    svgEl: svgEmpty,
    legendEl: makeMockEl(),
    measures: [],
    profile: prof,
    selectedMetrics: new Set(["weight"]),
    range: "7d"
  });
  assert.equal(svgEmpty.classList.contains("is-empty"), true);

  const svgSingle = makeMockEl();
  renderWeightChart({
    svgEl: svgSingle,
    legendEl: makeMockEl(),
    measures: [
      { date: "2026-12-01", weight: 85.0 },
      { date: "2026-12-20", weight: 83.0 }
    ],
    profile: prof,
    selectedMetrics: new Set(["weight"]),
    range: "7d"
  });
  assert.equal(svgSingle.classList.contains("is-empty"), true);
  assert.ok(svgSingle.innerHTML.includes("1 seule date mesurée"));
});

test("validateMealEntry normalizes meal slots and preserves backward compatibility", () => {
  assert.deepEqual(MEAL_SLOT_ORDER, ["petit_dej", "dejeuner", "diner", "collation"]);
  assert.ok(MEAL_SLOTS.petit_dej && MEAL_SLOTS.dejeuner && MEAL_SLOTS.diner && MEAL_SLOTS.collation);

  for (const slot of MEAL_SLOT_ORDER) {
    const entry = validateMealEntry({ id: `m_${slot}`, date: "2026-12-30", name: "Test", kcal: 300, p: 20, l: 10, g: 30, source: "plan", slot });
    assert.equal(entry.slot, slot);
  }

  const missingSlot = validateMealEntry({ id: "m_legacy", date: "2026-12-30", name: "Legacy", kcal: 250, p: 15, l: 8, g: 25, source: "extra" });
  assert.equal(missingSlot.slot, "");

  const unknownSlot = validateMealEntry({ id: "m_unknown", date: "2026-12-30", name: "Unknown", kcal: 250, slot: "midnight_snack" });
  assert.equal(unknownSlot.slot, "");
  assert.equal(normalizeMealSlot(null), "");
});

test("validateBackupObject round-trips meal slots and defaults legacy entries", () => {
  const snap = createDemoSnapshot("2026-12-30");
  snap.meals[0].slot = "petit_dej";
  snap.meals[1].slot = "dejeuner";
  delete snap.meals[2].slot;
  snap.meals[3].slot = "invalid_slot";

  const backup = buildBackupObject(snap);
  const validated = validateBackupObject(backup);
  assert.equal(validated.meals[0].slot, "petit_dej");
  assert.equal(validated.meals[1].slot, "dejeuner");
  assert.equal(validated.meals[2].slot, "");
  assert.equal(validated.meals[3].slot, "");
});

test("updateMealEntry preserves id and source and validates bounds", () => {
  const initial = [
    validateMealEntry({ id: "ml_1", date: "2026-12-30", name: "Poulet riz", kcal: 550, p: 45, l: 12, g: 60, source: "plan", slot: "dejeuner" })
  ];
  const updated = updateMealEntry(initial, "ml_1", {
    id: "hacked_id",
    source: "extra",
    name: "Poulet riz ajusté",
    kcal: "600",
    p: "50",
    l: "14",
    g: "65",
    slot: "diner"
  });
  assert.equal(updated[0].id, "ml_1");
  assert.equal(updated[0].source, "plan");
  assert.equal(updated[0].name, "Poulet riz ajusté");
  assert.equal(updated[0].kcal, 600);
  assert.equal(updated[0].p, 50);
  assert.equal(updated[0].l, 14);
  assert.equal(updated[0].g, 65);
  assert.equal(updated[0].slot, "diner");

  assert.throws(() => updateMealEntry(initial, "ml_1", { name: "   " }), /sans nom/);
  assert.throws(() => updateMealEntry(initial, "ml_1", { kcal: "" }), /Calories invalides/);
  assert.throws(() => updateMealEntry(initial, "ml_1", { kcal: 15000 }), /Calories invalides/);
  assert.throws(() => updateMealEntry(initial, "ml_1", { p: 600 }), /Protéines invalides/);
  assert.throws(() => updateMealEntry(initial, "missing", { kcal: 500 }), /introuvable/);
});

test("updateMeasureEntry preserves id and validates weigh-in bounds", () => {
  const initial = [
    validateMeasureEntry({ id: "m_1", date: "2026-12-29", weight: 82.4, fat: 20.1, muscle: 42.0, lean: 65.8, water: 57.5 })
  ];
  const updated = updateMeasureEntry(initial, "m_1", {
    id: "changed_id",
    date: "2026-12-30",
    weight: "81.9",
    fat: "19.8",
    muscle: "42.3",
    lean: "65.7",
    water: "57.8"
  });
  assert.equal(updated[0].id, "m_1");
  assert.equal(updated[0].date, "2026-12-30");
  assert.equal(updated[0].weight, 81.9);
  assert.equal(updated[0].fat, 19.8);
  assert.equal(updated[0].muscle, 42.3);
  assert.equal(updated[0].lean, 65.7);
  assert.equal(updated[0].water, 57.8);

  assert.throws(() => updateMeasureEntry(initial, "m_1", { weight: 20 }), /Poids hors bornes/);
  assert.throws(() => updateMeasureEntry(initial, "m_1", { date: "2026-02-30" }), /Date calendaire invalide/);
  assert.throws(() => updateMeasureEntry(initial, "m_1", { lean: 90 }), /Masse maigre invalide/);
  assert.throws(() => updateMeasureEntry(initial, "missing", { weight: 80 }), /introuvable/);
});

test("cloneMealsForDate and cloneMealEntry clone meals with fresh unique IDs", () => {
  const meals = [
    validateMealEntry({ id: "ml_a", date: "2026-12-29", name: "Omelette", kcal: 380, p: 28, l: 18, g: 12, source: "plan", slot: "petit_dej" }),
    validateMealEntry({ id: "ml_b", date: "2026-12-29", name: "Poulet quinoa", kcal: 540, p: 46, l: 12, g: 58, source: "plan", slot: "dejeuner" }),
    validateMealEntry({ id: "ml_c", date: "2026-12-30", name: "Yaourt", kcal: 150, p: 12, l: 4, g: 15, source: "extra", slot: "collation" })
  ];

  const cloned = cloneMealsForDate(meals, "2026-12-29", "2026-12-30");
  assert.equal(cloned.length, 2);
  const allIds = new Set([...meals.map(m => m.id), ...cloned.map(m => m.id)]);
  assert.equal(allIds.size, meals.length + cloned.length);
  assert.equal(cloned[0].date, "2026-12-30");
  assert.equal(cloned[0].name, "Omelette");
  assert.equal(cloned[0].slot, "petit_dej");
  assert.equal(cloned[0].source, "plan");
  assert.equal(cloned[1].date, "2026-12-30");
  assert.equal(cloned[1].slot, "dejeuner");

  assert.deepEqual(cloneMealsForDate(meals, "2026-12-20", "2026-12-30"), []);

  const dup = cloneMealEntry(meals[2], "2026-12-30", allIds);
  assert.notEqual(dup.id, meals[2].id);
  assert.equal(dup.name, "Yaourt");
  assert.equal(dup.slot, "collation");
});

function createMockLocalStorage(initial = {}, { failSet = false } = {}) {
  const store = new Map(Object.entries(initial));
  return {
    get length() { return store.size; },
    key(i) { return Array.from(store.keys())[i] ?? null; },
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) {
      if (failSet) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      store.set(k, String(v));
    },
    removeItem(k) { store.delete(k); },
    _store: store
  };
}

test("persistAllState reports failed localStorage keys under QuotaExceededError", async () => {
  const origLocalStorage = globalThis.localStorage;
  resetQuarantineState();
  globalThis.localStorage = createMockLocalStorage({}, { failSet: true });
  try {
    const snap = createDemoSnapshot("2026-12-31");
    snap.isDemoMode = false;
    const health = persistAllState(snap);
    assert.equal(health.ok, false);
    assert.equal(health.localStorageOk, false);
    assert.ok(health.failedKeys.includes(STORAGE_KEYS.meals));
    assert.ok(health.failedKeys.includes(STORAGE_KEYS.profile));
    assert.equal(health.idbStatus, "pending");
    const idbOk = await health.idbPromise;
    assert.equal(idbOk, false);
  } finally {
    resetQuarantineState();
    globalThis.localStorage = origLocalStorage;
  }
});

test("corrupt JSON is quarantined without overwriting raw value and excludes gistToken from export", () => {
  const origLocalStorage = globalThis.localStorage;
  resetQuarantineState();
  const corruptRaw = '[{"id":"ml_1","name":"Cassé"';
  const mockLs = createMockLocalStorage({
    [STORAGE_KEYS.meals]: corruptRaw,
    [STORAGE_KEYS.gistToken]: "secret_token_do_not_export"
  });
  globalThis.localStorage = mockLs;
  try {
    const loadedMeals = loadInitialMeals();
    assert.deepEqual(loadedMeals, []);
    assert.equal(hasQuarantinedKeys(), true);
    assert.equal(isKeyQuarantined(STORAGE_KEYS.meals), true);

    const entries = getQuarantinedEntries();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].key, STORAGE_KEYS.meals);
    assert.equal(entries[0].raw, corruptRaw);
    assert.ok(entries[0].backupKey && entries[0].backupKey.startsWith(QUARANTINE_PREFIX));
    assert.equal(mockLs.getItem(entries[0].backupKey), corruptRaw);

    // persistAllState must not overwrite the corrupt key and must pause IDB mirror
    const snap = createDemoSnapshot("2026-12-31");
    snap.isDemoMode = false;
    snap.meals = [];
    const health = persistAllState(snap);
    assert.equal(health.ok, true);
    assert.ok(health.skippedQuarantinedKeys.includes(STORAGE_KEYS.meals));
    assert.equal(health.idbStatus, "paused");
    assert.equal(mockLs.getItem(STORAGE_KEYS.meals), corruptRaw);

    // Quarantine export contains raw payload and never includes gistToken
    const qExport = buildQuarantineExportObject();
    assert.equal(qExport.entries.length, 1);
    assert.equal(qExport.entries[0].raw, corruptRaw);
    assert.equal(JSON.stringify(qExport).includes("secret_token_do_not_export"), false);

    // Clearing quarantine removes corrupt & backup keys and re-enables writes
    clearQuarantinedKeys({ removeCorruptValues: true });
    assert.equal(hasQuarantinedKeys(), false);
    assert.equal(mockLs.getItem(STORAGE_KEYS.meals), null);
    assert.equal(mockLs.getItem(entries[0].backupKey), null);

    // Non-protected keys or quota-full quarantine still preserve raw value in memory
    globalThis.localStorage = createMockLocalStorage({ [STORAGE_KEYS.measures]: "{bad_json" }, { failSet: true });
    const fallback = safeStorageGetJson(STORAGE_KEYS.measures, []);
    assert.deepEqual(fallback, []);
    const memEntries = getQuarantinedEntries();
    assert.equal(memEntries.length, 1);
    assert.equal(memEntries[0].storedInLocal, false);
    assert.equal(memEntries[0].raw, "{bad_json");
  } finally {
    resetQuarantineState();
    globalThis.localStorage = origLocalStorage;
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

test("persistStateKeys writes only requested keys and persistStateKeys(state) falls back to all 13 keys", async () => {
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

    // Omitting keys falls back to writing/removing all 13 persisted keys
    persistStateKeys(state);
    const touched = new Set([
      ...mocks.setCalls.map(c => c.key),
      ...mocks.removeCalls
    ]);
    assert.equal(touched.size, 13);
    assert.ok(touched.has(STORAGE_KEYS.dayTypeDate));
    assert.ok(touched.has(STORAGE_KEYS.batchSelection));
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

test("computeTargets never returns a target below the total of its own macros", () => {
  const prof = {
    ...DEFAULT_PROFILE, configured: true, sex: "female", age: 45, heightCm: 160, weightKg: 75, targetWeightKg: 65,
    activity: 1.2, tdeeOverride: null, useKatch: false, protPerKg: 2, fatPerKg: 0.8
  };
  const calc = computeTargets(prof, "s1_s3");
  assert.equal(calc.raisedToMacros, true);
  for (const day of [calc.avg, calc.train, calc.off]) {
    assert.ok(day.kcal >= day.p * 4 + day.l * 9 + day.g * 4, `${day.kcal} kcal is below its macros`);
  }
  const roomy = computeTargets({ ...prof, sex: "male", heightCm: 180, activity: 1.6 }, "s1_s3");
  assert.equal(roomy.raisedToMacros, false);
});

test("weigh-ins too far apart never confirm a plateau", () => {
  const measures = [{ id: "a", date: "2026-06-01", weight: 80 }, { id: "b", date: "2026-12-03", weight: 80 }];
  const summary = computeWeightTrendSummary(measures);
  assert.equal(summary.trendDeltaKg, null);
  const timeline = evaluatePhaseTimeline({
    profile: { ...DEFAULT_PROFILE, configured: true, weightKg: 80, targetWeightKg: 70, startDate: "2026-06-01" },
    metaPhase: "s1_s3", phaseStartedAt: "2026-06-01", measures, todayYmd: "2026-12-04"
  });
  assert.equal(timeline.trendKg, null);
  assert.doesNotMatch(timeline.suggestion.reason, /plateau confirmé/);
});

test("getTargetForDate applies the selected day type to today only", () => {
  const calc = { avg: { kcal: 2000 }, train: { kcal: 2200 }, off: { kcal: 1800 } };
  assert.equal(getTargetForDate(calc, "train", "2026-12-30", "2026-12-30").kcal, 2200);
  assert.equal(getTargetForDate(calc, "train", "2026-12-29", "2026-12-30").kcal, 2000);
  assert.equal(getTargetForDate(null, "train", "2026-12-30", "2026-12-30"), null);
});

test("clampMealName keeps the suffix and the length limit", () => {
  assert.equal(clampMealName("  Riz  ", " (100 g)"), "Riz (100 g)");
  const long = clampMealName("x".repeat(400), " (100 g)");
  assert.equal(long.length, MAX_MEAL_NAME_LEN);
  assert.ok(long.endsWith("… (100 g)"));
});

test("day type expires at midnight, long names are kept and refused entries are set aside", () => {
  const origLS = globalThis.localStorage;
  resetQuarantineState();
  const ls = createMockLocalStorage({
    [STORAGE_KEYS.dayType]: "train",
    [STORAGE_KEYS.dayTypeDate]: addDaysYmd(getTodayYmd(), -1),
    [STORAGE_KEYS.meals]: JSON.stringify([
      { id: "long", date: "2026-12-30", name: "y".repeat(260), kcal: 300, p: 10, l: 10, g: 10 },
      { id: "bad", date: "2026-12-30", name: "Calories impossibles", kcal: 99999, p: 10, l: 10, g: 10 }
    ])
  });
  globalThis.localStorage = ls;
  try {
    assert.equal(loadInitialDayType(), "avg");
    ls.setItem(STORAGE_KEYS.dayTypeDate, getTodayYmd());
    assert.equal(loadInitialDayType(), "train");

    const loaded = loadInitialMeals();
    assert.deepEqual(loaded.map(m => m.id), ["long"]);
    assert.equal(loaded[0].name.length, MAX_MEAL_NAME_LEN);
    loadInitialMeals(); // loading twice does not duplicate the copy
    const rejected = getRejectedEntries();
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].list, "meals");
    assert.equal(rejected[0].entry.id, "bad");
  } finally {
    resetQuarantineState();
    globalThis.localStorage = origLS;
  }
});

test("archiveIdbMirror keeps the healthy copy after the mirror is overwritten by an empty state", async () => {
  const origLS = globalThis.localStorage;
  const origIDB = globalThis.indexedDB;
  await clearIdbMirror();
  const mocks = createStorageAndIdbMocks();
  globalThis.localStorage = mocks.localStorageMock;
  globalThis.indexedDB = mocks.indexedDBMock;
  try {
    const state = makeSampleState();
    await syncStateToIdb(state);
    assert.equal(await archiveIdbMirror(), true);
    await syncStateToIdb({ ...state, meals: [], measures: [] });
    const copy = await readSafetyCopy("beforeReset");
    assert.equal(copy.data.meals.length, state.meals.length);
    assert.equal(copy.data.measures.length, state.measures.length);
  } finally {
    if (mocks.idbStats.lastDb?.onclose) mocks.idbStats.lastDb.onclose();
    cancelPendingIdbSync();
    globalThis.localStorage = origLS;
    globalThis.indexedDB = origIDB;
  }
});

test("a Gist written by an earlier version still decrypts and restores", async () => {
  const envelope = fs.readFileSync(new URL("./fixtures/gist-envelope-v1.json", import.meta.url), "utf8");
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    files: { "suivi_poids_encrypted.json": { truncated: false, content: envelope } }
  }), { status: 200 });
  try {
    const pulled = await pullEncryptedGist({
      token: "test_token_placeholder", gistId: "abcdef0123456789abcdef0123456789", passphrase: "mot-de-passe-test"
    });
    const valid = validateBackupObject(pulled, DEFAULT_PROFILE, "avg");
    assert.equal(valid.profile.weightKg, 82);
    assert.equal(valid.metaPhase, "plateau1");
    assert.equal(valid.rotationIdx, 2);
    assert.equal(valid.meals[0].name, "Repas test");
    assert.equal(valid.measures[0].weight, 82);
    assert.deepEqual(valid.checkedSteps, { s1: true });
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("the backup sent to the Gist keeps its format and carries no local-only key", () => {
  const backup = buildBackupObject(makeSampleState());
  assert.equal(backup.app, "plan-alimentaire-seche");
  assert.equal(backup.version, 2);
  assert.deepEqual(Object.keys(backup.data).sort(), [
    "batchSelection", "checkedSteps", "dayType", "meals", "measures", "metaPhase",
    "phaseStartedAt", "profile", "rotationIdx", "savedFoods"
  ]);
});

test("isWeighInDue allows two weigh-ins a week, three days apart", () => {
  const on = (...dates) => dates.map(date => ({ date, weight: 80 }));
  assert.equal(isWeighInDue([], "2026-12-31"), true);
  assert.equal(isWeighInDue(on("2026-12-31"), "2026-12-31"), false);
  assert.equal(isWeighInDue(on("2026-12-29"), "2026-12-31"), false);
  assert.equal(isWeighInDue(on("2026-12-28"), "2026-12-31"), true); // Monday then Thursday
  assert.equal(isWeighInDue(on("2026-12-21", "2026-12-24"), "2026-12-28"), true); // next Monday
  assert.equal(isWeighInDue(on("2026-12-25", "2026-12-28"), "2026-12-31"), false); // would be a third
});
