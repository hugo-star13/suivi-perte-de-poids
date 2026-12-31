import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_PROFILE,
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
