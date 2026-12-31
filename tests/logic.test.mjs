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
import { renderCalorieReport } from "../js/charts.js";
import { addDaysYmd, formatInt, getTodayYmd } from "../js/utils.js";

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

function createMockCalorieDom() {
  const classes = new Set();
  const attrs = new Map();
  return {
    splitWrapEl: { innerHTML: "" },
    statsEl: { innerHTML: "" },
    legendEl: { innerHTML: "" },
    svgEl: {
      innerHTML: "",
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, v),
      getAttribute: (k) => attrs.get(k)
    }
  };
}

function extractRollingPointsFromSvg(svgHtml) {
  const pts = [];
  const re = /<circle cx="([^"]+)" cy="([^"]+)" r="3\.2" fill="var\(--carb\)"><title>(\d{4}-\d{2}-\d{2}) · Moy\. mobile 7 j : ([^<]+) kcal \((\d+) j\)<\/title><\/circle>/g;
  let m;
  while ((m = re.exec(svgHtml)) !== null) {
    pts.push({
      cx: Number(m[1]),
      cy: Number(m[2]),
      date: m[3],
      valText: m[4],
      count: Number(m[5])
    });
  }
  return pts;
}

function computeReferenceRolling(meals, selectedDate, range) {
  const todayYmd = getTodayYmd();
  const byDate = new Map();
  for (const m of meals) {
    const d = (typeof m.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(m.date)) ? m.date : todayYmd;
    const prev = byDate.get(d) || { date: d, plan: 0, extra: 0, hasLogs: true };
    if (m.source === "plan") prev.plan += m.kcal;
    else prev.extra += m.kcal;
    byDate.set(d, prev);
  }
  const allSortedDates = Array.from(byDate.keys()).sort();
  let visibleDates = [];
  if (range === "all") {
    visibleDates = allSortedDates;
  } else {
    const winLen = range === "7d" ? 7 : (range === "14d" ? 14 : 30);
    for (let k = winLen - 1; k >= 0; k--) {
      const dt = addDaysYmd(selectedDate, -k);
      if (byDate.has(dt)) visibleDates.push(dt);
    }
  }
  if (visibleDates.length < 2) return [];
  return visibleDates.map(dt => {
    const winStart = addDaysYmd(dt, -6);
    const vals = [];
    byDate.forEach((entry, k) => {
      if (k >= winStart && k <= dt) vals.push(entry.plan + entry.extra);
    });
    const avg = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);
    return { date: dt, valText: formatInt(Math.round(avg)), count: vals.length };
  });
}

test("renderCalorieReport 7-day rolling average matches reference across all/30d/14d/7d, lookback dates and sparse gaps", () => {
  // Sparse history with:
  // - lookback cluster 1..6 days before 7d/14d/30d windows
  // - gap longer than 7 days (e.g. 2026-01-05 -> 2026-01-25)
  // - multiple meals per day (plan + extra)
  const sampleDays = [
    { date: "2026-01-01", plan: 1800, extra: 200 },
    { date: "2026-01-03", plan: 1600, extra: 300 },
    { date: "2026-01-05", plan: 1900, extra: 100 },
    // 20-day gap (> 7 days)
    { date: "2026-01-25", plan: 2100, extra: 150 },
    { date: "2026-01-28", plan: 1700, extra: 250 },
    // Lookback dates before 30d window ending 2026-03-10 (window starts 2026-02-09)
    { date: "2026-02-05", plan: 1500, extra: 400 },
    { date: "2026-02-08", plan: 2000, extra: 100 },
    { date: "2026-02-09", plan: 1850, extra: 50 },
    { date: "2026-02-11", plan: 1750, extra: 350 },
    // Lookback dates before 14d window ending 2026-03-10 (window starts 2026-02-25)
    { date: "2026-02-21", plan: 1600, extra: 200 },
    { date: "2026-02-24", plan: 1950, extra: 150 },
    { date: "2026-02-25", plan: 2200, extra: 100 },
    // Lookback dates before 7d window ending 2026-03-10 (window starts 2026-03-04)
    { date: "2026-03-01", plan: 1400, extra: 300 },
    { date: "2026-03-03", plan: 1650, extra: 250 },
    { date: "2026-03-04", plan: 1900, extra: 200 },
    { date: "2026-03-06", plan: 2050, extra: 150 },
    { date: "2026-03-08", plan: 1800, extra: 100 },
    { date: "2026-03-10", plan: 1700, extra: 400 }
  ];
  const meals = [];
  sampleDays.forEach((d, idx) => {
    meals.push({ id: `p_${idx}`, date: d.date, name: "Plan", kcal: d.plan, p: 120, l: 45, g: 150, source: "plan" });
    meals.push({ id: `e_${idx}`, date: d.date, name: "Extra", kcal: d.extra, p: 10, l: 10, g: 20, source: "extra" });
  });

  const selectedDate = "2026-03-10";
  for (const range of ["all", "30d", "14d", "7d"]) {
    const dom = createMockCalorieDom();
    renderCalorieReport({
      ...dom,
      meals,
      profile: DEFAULT_PROFILE,
      dayType: "avg",
      metaPhase: "s1_s3",
      selectedDate,
      range
    });
    const actual = extractRollingPointsFromSvg(dom.svgEl.innerHTML).map(({ date, valText, count }) => ({
      date,
      valText,
      count
    }));
    const expected = computeReferenceRolling(meals, selectedDate, range);
    assert.deepEqual(actual, expected, `rolling average mismatch for range=${range}`);
  }

  // Explicitly verify lookback before days[0] for 7d:
  // days[0] is 2026-03-04, winStart is 2026-02-26 -> includes 2026-03-01 (1700), 2026-03-03 (1900), 2026-03-04 (2100) => avg 1900, count 3
  const dom7d = createMockCalorieDom();
  renderCalorieReport({
    ...dom7d,
    meals,
    profile: DEFAULT_PROFILE,
    dayType: "avg",
    metaPhase: "s1_s3",
    selectedDate,
    range: "7d"
  });
  const pts7d = extractRollingPointsFromSvg(dom7d.svgEl.innerHTML);
  assert.equal(pts7d[0].date, "2026-03-04");
  assert.equal(pts7d[0].count, 3);
  assert.equal(pts7d[0].valText, formatInt(1900));
});

test("renderCalorieReport handles empty meals and missing/invalid meal dates falling back to todayYmd", () => {
  const emptyDom = createMockCalorieDom();
  renderCalorieReport({
    ...emptyDom,
    meals: [],
    profile: DEFAULT_PROFILE,
    dayType: "avg",
    metaPhase: "s1_s3",
    selectedDate: "2026-03-10",
    range: "all"
  });
  assert.equal(emptyDom.svgEl.classList.contains("is-empty"), true);

  const todayYmd = getTodayYmd();
  const yesterdayYmd = addDaysYmd(todayYmd, -1);
  const fallbackDom = createMockCalorieDom();
  renderCalorieReport({
    ...fallbackDom,
    meals: [
      { id: "m1", date: yesterdayYmd, name: "Hier", kcal: 1800, p: 130, l: 50, g: 160, source: "plan" },
      { id: "m2", date: "", name: "Sans date", kcal: 600, p: 40, l: 15, g: 50, source: "plan" },
      { id: "m3", date: "not-a-date", name: "Date invalide", kcal: 400, p: 20, l: 10, g: 40, source: "extra" }
    ],
    profile: DEFAULT_PROFILE,
    dayType: "avg",
    metaPhase: "s1_s3",
    selectedDate: todayYmd,
    range: "7d"
  });
  assert.equal(fallbackDom.svgEl.classList.contains("is-empty"), false);
  // Today total should combine both missing-date and invalid-date meals (600 + 400 = 1000 kcal)
  assert.ok(fallbackDom.splitWrapEl.innerHTML.includes(`${formatInt(1000)} kcal`));
  const pts = extractRollingPointsFromSvg(fallbackDom.svgEl.innerHTML);
  assert.equal(pts.length, 2);
  assert.equal(pts[1].date, todayYmd);
  assert.equal(pts[1].count, 2);
  assert.equal(pts[1].valText, formatInt(1400)); // (1800 + 1000) / 2
});

test("renderCalorieReport scales linearly from 365 to 730 days (2,920 meals)", () => {
  const buildMeals = (numDays) => {
    const meals = [];
    const startDate = "2024-01-01";
    let lastDate = startDate;
    for (let d = 0; d < numDays; d++) {
      const dt = addDaysYmd(startDate, d);
      lastDate = dt;
      for (let j = 0; j < 4; j++) {
        meals.push({
          id: `m_${d}_${j}`,
          date: dt,
          name: `Meal ${j}`,
          kcal: 450 + ((d + j) % 5) * 30,
          p: 35,
          l: 15,
          g: 45,
          source: j < 3 ? "plan" : "extra"
        });
      }
    }
    return { meals, lastDate };
  };

  const measureAvgMs = (numDays) => {
    const { meals, lastDate } = buildMeals(numDays);
    const dom = createMockCalorieDom();
    const params = {
      ...dom,
      meals,
      profile: DEFAULT_PROFILE,
      dayType: "avg",
      metaPhase: "s1_s3",
      selectedDate: lastDate,
      range: "all"
    };
    // Warm up JIT
    for (let i = 0; i < 5; i++) renderCalorieReport(params);
    const runs = 10;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) renderCalorieReport(params);
    return { avgMs: (performance.now() - t0) / runs, dom };
  };

  const res365 = measureAvgMs(365);
  const res730 = measureAvgMs(730);

  const pts = extractRollingPointsFromSvg(res730.dom.svgEl.innerHTML);
  assert.equal(pts.length, 730);
  assert.equal(pts[0].count, 1);
  assert.equal(pts[6].count, 7);
  assert.equal(pts[729].count, 7);

  // Doubling days from 365 -> 730 should scale linearly (~<= 2.5x), not quadratically
  const ratio = res730.avgMs / Math.max(0.01, res365.avgMs);
  assert.ok(
    ratio < 2.6,
    `expected linear O(D) scaling 730d/365d (<2.6x), got ${ratio.toFixed(2)}x (${res365.avgMs.toFixed(2)} ms -> ${res730.avgMs.toFixed(2)} ms)`
  );
});
