import { round5, round25, formatInt, formatDec, getTodayYmd, addDaysYmd, diffDaysYmd, isValidCalendarDate, parseOptionalBound } from "./utils.js";

export const DEFAULT_PROFILE = {
  configured: false,
  sex: "male",
  age: null,
  heightCm: null,
  weightKg: null,
  targetWeightKg: null,
  bodyFatPct: null,
  musclePct: null,
  leanMassKg: null,
  useKatch: false,
  activity: 1.55,
  tdeeOverride: null,
  trainDays: 3,
  deficitTrain: 375,
  deficitOff: 625,
  protPerKg: 2.0,
  fatPerKg: 0.8,
  startDate: null
};

const VALID_ACTIVITIES = [1.2, 1.375, 1.55, 1.6, 1.725];

export const MEAL_SLOTS = {
  petit_dej: { id: "petit_dej", label: "Petit-déjeuner" },
  dejeuner: { id: "dejeuner", label: "Déjeuner" },
  diner: { id: "diner", label: "Dîner" },
  collation: { id: "collation", label: "Collation" }
};

export const MEAL_SLOT_ORDER = ["petit_dej", "dejeuner", "diner", "collation"];

export function normalizeMealSlot(slot) {
  return (typeof slot === "string" && Object.prototype.hasOwnProperty.call(MEAL_SLOTS, slot)) ? slot : "";
}

export const META_PHASES = {
  s1_s3: {
    id: "s1_s3",
    label: "S1–S3 (Base)",
    shortLabel: "Base",
    carbMult: 1.0,
    fatMult: 1.0,
    kcalDelta: 0,
    useMaintenance: false,
    desc: "Déficit de départ : quantités de référence (glucides 100 %, lipides 100 %, protéines & légumes 100 %)."
  },
  plateau1: {
    id: "plateau1",
    label: "Plateau 1 (-175 kcal)",
    shortLabel: "Plateau 1",
    carbMult: 0.85,
    fatMult: 0.90,
    kcalDelta: -175,
    useMaintenance: false,
    desc: "14–21 j sans baisse : glucides ×0,85, lipides ×0,90 ; protéines & légumes maintenus à 100 %."
  },
  plateau2: {
    id: "plateau2",
    label: "Plateau 2 (Plancher)",
    shortLabel: "Plateau 2",
    carbMult: 0.72,
    fatMult: 0.80,
    kcalDelta: -325,
    useMaintenance: false,
    desc: "Plancher mi-parcours : glucides ×0,72, lipides ×0,80 ; protéines & légumes maintenus à 100 %."
  },
  diet_break: {
    id: "diet_break",
    label: "Diet Break (Maint.)",
    shortLabel: "Diet Break",
    carbMult: 1.22,
    fatMult: 1.05,
    kcalDelta: 0,
    useMaintenance: true,
    desc: "7–14 j à maintenance : glucides ×1,22, lipides ×1,05 ; protéines & légumes maintenus à 100 %."
  },
  reverse: {
    id: "reverse",
    label: "Reverse Exit (+175 kcal)",
    shortLabel: "Reverse",
    carbMult: 1.12,
    fatMult: 1.00,
    kcalDelta: 175,
    useMaintenance: false,
    desc: "Sortie progressive : glucides ×1,12, lipides ×1,00 ; protéines & légumes maintenus à 100 %."
  }
};

export const META_PHASE_ORDER = ["s1_s3", "plateau1", "plateau2", "diet_break", "reverse"];

export function getActivePhase(phaseId) {
  return META_PHASES[phaseId] || META_PHASES.s1_s3;
}

function profileValidationError(message, fieldId = null) {
  const err = new Error(message);
  if (fieldId) err.fieldId = fieldId;
  return err;
}

export function validateProfile(raw, requireConfiguredFlag = false) {
  if (!raw || typeof raw !== "object") throw profileValidationError("Profil invalide.");
  const sex = raw.sex === "female" ? "female" : raw.sex === "male" ? "male" : null;
  if (!sex) throw profileValidationError("Sexe invalide.", "pSex");
  const mustHaveBio = Boolean(requireConfiguredFlag || raw.configured);

  const ageRaw = parseOptionalBound(raw.age, 14, 100, "Âge (ans)", "pAge");
  const heightRaw = parseOptionalBound(raw.heightCm, 120, 240, "Taille (cm)", "pHeight");
  const weightKg = parseOptionalBound(raw.weightKg, 30, 300, "Poids (kg)", "pWeight");
  const targetWeightKg = parseOptionalBound(raw.targetWeightKg, 30, 300, "Poids cible (kg)", "pTargetWeight");

  if (mustHaveBio) {
    if (ageRaw === null) throw profileValidationError("Âge requis (14–100 ans).", "pAge");
    if (heightRaw === null) throw profileValidationError("Taille requise (120–240 cm).", "pHeight");
    if (weightKg === null) throw profileValidationError("Poids actuel requis (30–300 kg).", "pWeight");
    if (targetWeightKg === null) throw profileValidationError("Poids cible requis (30–300 kg).", "pTargetWeight");
  }

  const bodyFatPct = parseOptionalBound(raw.bodyFatPct, 3, 65, "Masse grasse (%)", "pBodyFat");
  const musclePct = parseOptionalBound(raw.musclePct, 5, 95, "Masse musculaire (%)", "pMuscle");

  const leanMassKg = parseOptionalBound(raw.leanMassKg, 20, 200, "Masse maigre (kg)", "pLeanMass");
  if (leanMassKg !== null && weightKg !== null && leanMassKg >= weightKg) {
    throw profileValidationError("Masse maigre hors bornes (20–200 kg, inférieure au poids).", "pLeanMass");
  }

  const activity = Number(raw.activity);
  if (!VALID_ACTIVITIES.some(v => Math.abs(v - activity) < 0.0001)) {
    throw profileValidationError("Niveau d'activité invalide.", "pActivity");
  }

  const tdeeRaw = parseOptionalBound(raw.tdeeOverride, 1000, 7000, "TDEE manuel (kcal)", "pTdeeOverride");
  const tdeeOverride = tdeeRaw === null ? null : Math.round(tdeeRaw);

  const trainDays = Number(raw.trainDays);
  if (!Number.isFinite(trainDays) || trainDays < 0 || trainDays > 7 || !Number.isInteger(trainDays)) {
    throw profileValidationError("Séances/semaine invalides (0–7).", "pTrainDays");
  }

  let legacyTrain = DEFAULT_PROFILE.deficitTrain;
  let legacyOff = DEFAULT_PROFILE.deficitOff;
  if (raw.deficit !== undefined && raw.deficit !== null && String(raw.deficit).trim() !== "") {
    const baseDef = Number(raw.deficit);
    const delta = Number(raw.cycleDelta || 0);
    if (!Number.isFinite(baseDef) || baseDef < 0 || baseDef > 1200) {
      throw profileValidationError("Déficit hors bornes (0–1200 kcal).", "pDeficitTrain");
    }
    if (!Number.isFinite(delta) || delta < 0 || delta > 300) {
      throw profileValidationError("Modulation hors bornes (0–300 kcal).", "pDeficitOff");
    }
    legacyTrain = Math.max(0, Math.min(1200, Math.round(baseDef - delta)));
    legacyOff = Math.max(0, Math.min(1200, Math.round(baseDef + delta)));
  }

  const hasDefTrain = raw.deficitTrain !== undefined && raw.deficitTrain !== null && String(raw.deficitTrain).trim() !== "";
  const hasDefOff = raw.deficitOff !== undefined && raw.deficitOff !== null && String(raw.deficitOff).trim() !== "";
  const deficitTrain = hasDefTrain ? Number(raw.deficitTrain) : legacyTrain;
  const deficitOff = hasDefOff ? Number(raw.deficitOff) : legacyOff;
  if (!Number.isFinite(deficitTrain) || deficitTrain < 0 || deficitTrain > 1200) {
    throw profileValidationError("Déficit Jour Training hors bornes (0–1200 kcal).", "pDeficitTrain");
  }
  if (!Number.isFinite(deficitOff) || deficitOff < 0 || deficitOff > 1200) {
    throw profileValidationError("Déficit Jour Off hors bornes (0–1200 kcal).", "pDeficitOff");
  }

  const protPerKg = Number(raw.protPerKg);
  if (!Number.isFinite(protPerKg) || protPerKg < 1.2 || protPerKg > 2.8) {
    throw profileValidationError("Protéines hors bornes (1,2–2,8 g/kg).", "pProtPerKg");
  }
  const fatPerKg = Number(raw.fatPerKg);
  if (!Number.isFinite(fatPerKg) || fatPerKg < 0.5 || fatPerKg > 1.5) {
    throw profileValidationError("Lipides hors bornes (0,5–1,5 g/kg).", "pFatPerKg");
  }

  let startDate = null;
  if (raw.startDate !== undefined && raw.startDate !== null && String(raw.startDate).trim() !== "") {
    const cleanStart = String(raw.startDate).trim();
    if (!isValidCalendarDate(cleanStart)) throw profileValidationError("Date de début du plan invalide.", "pStartDate");
    startDate = cleanStart;
  }

  const hasCompleteBio = ageRaw !== null && heightRaw !== null && weightKg !== null && targetWeightKg !== null;

  return {
    configured: Boolean(requireConfiguredFlag || raw.configured || hasCompleteBio),
    sex,
    age: ageRaw === null ? null : Math.round(ageRaw),
    heightCm: heightRaw === null ? null : Math.round(heightRaw),
    weightKg,
    targetWeightKg,
    bodyFatPct,
    musclePct,
    leanMassKg,
    useKatch: Boolean(raw.useKatch),
    activity,
    tdeeOverride,
    trainDays,
    deficitTrain: Math.round(deficitTrain),
    deficitOff: Math.round(deficitOff),
    protPerKg,
    fatPerKg,
    startDate
  };
}

export const MAX_MEAL_NAME_LEN = 200;
export const MAX_ENTRY_ID_LEN = 120;

// Long product names are shortened (suffix kept) so the entry never fails validation later on.
export function clampMealName(name, suffix = "") {
  const base = String(name || "").trim();
  return base.length + suffix.length > MAX_MEAL_NAME_LEN
    ? `${base.slice(0, MAX_MEAL_NAME_LEN - suffix.length - 1)}…${suffix}`
    : base + suffix;
}

export function validateMeasureEntry(m, idx = 0) {
  if (!m || typeof m.date !== "string" || !isValidCalendarDate(m.date)) {
    throw new Error(`Date calendaire invalide sur la mesure #${idx + 1}.`);
  }
  const rawId = typeof m.id === "string" ? m.id.trim() : "";
  if (rawId.length > MAX_ENTRY_ID_LEN) {
    throw new Error(`Identifiant trop long sur la mesure #${idx + 1} (max ${MAX_ENTRY_ID_LEN} caractères).`);
  }
  const weight = Number(m.weight);
  if (!Number.isFinite(weight) || weight < 30 || weight > 300) {
    throw new Error(`Poids hors bornes (30–300 kg) sur la mesure #${idx + 1}.`);
  }
  const fat = Number(m.fat || 0);
  const muscle = Number(m.muscle || 0);
  const water = Number(m.water || 0);
  const lean = Number(m.lean || 0);
  if (
    !Number.isFinite(fat) || fat < 0 || fat > 70 ||
    !Number.isFinite(muscle) || muscle < 0 || muscle > 95 ||
    !Number.isFinite(water) || water < 0 || water > 85
  ) {
    throw new Error(`Pourcentages hors bornes sur la mesure #${idx + 1}.`);
  }
  if (!Number.isFinite(lean) || lean < 0 || lean > 200 || (lean > 0 && lean >= weight)) {
    throw new Error(`Masse maigre invalide sur la mesure #${idx + 1} (doit être inférieure au poids).`);
  }
  return {
    id: rawId || `m_${m.date}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
    date: m.date,
    weight,
    fat,
    muscle,
    lean,
    water
  };
}

export function validateMealEntry(m, idx = 0) {
  const cleanName = (m && typeof m.name === "string") ? m.name.trim() : "";
  if (!cleanName) {
    throw new Error(`Repas #${idx + 1} sans nom.`);
  }
  if (cleanName.length > MAX_MEAL_NAME_LEN) {
    throw new Error(`Nom trop long sur le repas #${idx + 1} (max ${MAX_MEAL_NAME_LEN} caractères).`);
  }
  const rawId = typeof m.id === "string" ? m.id.trim() : "";
  if (rawId.length > MAX_ENTRY_ID_LEN) {
    throw new Error(`Identifiant trop long sur le repas #${idx + 1} (max ${MAX_ENTRY_ID_LEN} caractères).`);
  }
  const kcal = Number(m.kcal);
  const p = Number(m.p || 0);
  const l = Number(m.l || 0);
  const g = Number(m.g || 0);
  if (!Number.isFinite(kcal) || kcal < 0 || kcal > 10000) {
    throw new Error(`Calories invalides sur le repas #${idx + 1}.`);
  }
  if (!Number.isFinite(p) || p < 0 || p > 500) {
    throw new Error(`Protéines invalides sur le repas #${idx + 1}.`);
  }
  if (!Number.isFinite(l) || l < 0 || l > 500) {
    throw new Error(`Lipides invalides sur le repas #${idx + 1}.`);
  }
  if (!Number.isFinite(g) || g < 0 || g > 1500) {
    throw new Error(`Glucides invalides sur le repas #${idx + 1}.`);
  }
  const dateStr = (typeof m.date === "string" && isValidCalendarDate(m.date)) ? m.date : getTodayYmd();
  const source = m.source === "plan" ? "plan" : "extra";
  const slot = normalizeMealSlot(m.slot);
  const id = rawId || `ml_${dateStr}_${idx}_${Math.random().toString(36).slice(2, 7)}`;
  return { id, date: dateStr, name: cleanName, kcal, p, l, g, source, slot };
}

function makeUniqueEntryId(prefix, dateStr, idx, existingIds) {
  const used = existingIds instanceof Set ? existingIds : new Set();
  let candidate = `${prefix}_${dateStr}_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
  let attempt = 0;
  while (used.has(candidate)) {
    attempt += 1;
    candidate = `${prefix}_${dateStr}_${Date.now().toString(36)}_${idx}_${attempt}_${Math.random().toString(36).slice(2, 6)}`;
  }
  used.add(candidate);
  return candidate;
}

export function updateMealEntry(meals, id, patch) {
  if (!Array.isArray(meals)) throw new Error("Liste de repas invalide.");
  const idx = meals.findIndex(m => m && m.id === id);
  if (idx === -1) throw new Error("Repas introuvable.");
  const existing = meals[idx];
  const rawKcal = (patch && Object.prototype.hasOwnProperty.call(patch, "kcal")) ? patch.kcal : existing.kcal;
  const kcalVal = (typeof rawKcal === "string" && rawKcal.trim() === "") ? NaN : rawKcal;
  const candidate = {
    ...existing,
    ...(patch || {}),
    id: existing.id,
    source: existing.source,
    kcal: kcalVal
  };
  const validated = validateMealEntry(candidate, idx);
  const next = meals.slice();
  next[idx] = validated;
  return next;
}

export function updateMeasureEntry(measures, id, patch) {
  if (!Array.isArray(measures)) throw new Error("Liste de mesures invalide.");
  const idx = measures.findIndex(m => m && m.id === id);
  if (idx === -1) throw new Error("Mesure introuvable.");
  const existing = measures[idx];
  const candidate = {
    ...existing,
    ...(patch || {}),
    id: existing.id
  };
  const validated = validateMeasureEntry(candidate, idx);
  const next = measures.slice();
  next[idx] = validated;
  return next;
}

export function cloneMealEntry(meal, targetYmd, existingIds = new Set(), idx = 0) {
  if (!isValidCalendarDate(targetYmd)) {
    throw new Error("Date cible invalide.");
  }
  const normalized = validateMealEntry(meal, idx);
  const freshId = makeUniqueEntryId("ml", targetYmd, idx, existingIds);
  return {
    ...normalized,
    id: freshId,
    date: targetYmd
  };
}

export function cloneMealsForDate(meals, sourceYmd, targetYmd) {
  if (!Array.isArray(meals)) return [];
  if (!isValidCalendarDate(sourceYmd) || !isValidCalendarDate(targetYmd)) {
    throw new Error("Date calendaire invalide.");
  }
  const existingIds = new Set(meals.map(m => m && m.id).filter(Boolean));
  const sourceMeals = meals.filter(m => m && (m.date || "") === sourceYmd);
  return sourceMeals.map((m, idx) => cloneMealEntry(m, targetYmd, existingIds, idx));
}

// Two weigh-ins a week at most, at least 3 days apart (e.g. Monday and Thursday).
export function isWeighInDue(measures, todayYmd = getTodayYmd()) {
  const ages = measures.map(m => diffDaysYmd(m.date, todayYmd)).filter(days => days >= 0);
  return ages.every(days => days >= 3) && ages.filter(days => days < 7).length < 2;
}

export function getMeasureLeanKg(m) {
  if (typeof m.lean === "number" && m.lean > 0) return m.lean;
  if (typeof m.fat === "number" && m.fat > 0) return Number((m.weight * (1 - m.fat / 100)).toFixed(1));
  return 0;
}

export function getProfileLeanKg(prof) {
  if (!prof || typeof prof.weightKg !== "number" || prof.weightKg <= 0) return null;
  if (typeof prof.leanMassKg === "number" && prof.leanMassKg > 0 && prof.leanMassKg < prof.weightKg) {
    return prof.leanMassKg;
  }
  if (typeof prof.bodyFatPct === "number" && prof.bodyFatPct > 0 && prof.bodyFatPct < 70) {
    return Number((prof.weightKg * (1 - prof.bodyFatPct / 100)).toFixed(1));
  }
  return null;
}

export function getProfileMusclePct(prof) {
  if (!prof || typeof prof.musclePct !== "number" || !Number.isFinite(prof.musclePct)) return null;
  return prof.musclePct >= 5 && prof.musclePct <= 95 ? prof.musclePct : null;
}

export function computeWeightTrendSeries(measures, { alpha = 0.1 } = {}) {
  if (!Array.isArray(measures) || !measures.length) return [];
  const baseAlpha = Number.isFinite(alpha) && alpha > 0 && alpha <= 1 ? alpha : 0.1;
  const byDate = new Map();
  measures.forEach(m => {
    if (!m || !isValidCalendarDate(m.date) || typeof m.weight !== "number" || !Number.isFinite(m.weight) || m.weight <= 0) {
      return;
    }
    const prev = byDate.get(m.date);
    if (prev) {
      prev.sum += m.weight;
      prev.count += 1;
    } else {
      byDate.set(m.date, { date: m.date, sum: m.weight, count: 1 });
    }
  });
  const daily = Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(d => ({
      date: d.date,
      rawWeight: d.sum / d.count,
      count: d.count
    }));
  if (!daily.length) return [];

  const result = [];
  let prevTrend = daily[0].rawWeight;
  for (let i = 0; i < daily.length; i++) {
    const curr = daily[i];
    let trendWeight = curr.rawWeight;
    if (i > 0) {
      const dt = Math.max(1, diffDaysYmd(daily[i - 1].date, curr.date));
      const stepAlpha = 1 - Math.pow(1 - baseAlpha, dt);
      trendWeight = prevTrend + stepAlpha * (curr.rawWeight - prevTrend);
    }
    prevTrend = trendWeight;
    result.push({
      date: curr.date,
      rawWeight: Number(curr.rawWeight.toFixed(4)),
      trendWeight: Number(trendWeight.toFixed(4)),
      count: curr.count
    });
  }
  return result;
}

export function computeWeightTrendSummary(measures, options = {}) {
  const series = computeWeightTrendSeries(measures, options);
  if (!series.length) return null;
  const latest = series[series.length - 1];
  const windowStart = addDaysYmd(latest.date, -14);
  const inWindow = series.filter(p => p.date >= windowStart && p.date <= latest.date);
  const ref = inWindow.length >= 2 ? inWindow[0] : null;

  let trendDeltaKg = null;
  let trendSpanDays = 0;
  let weeklyRateKg = null;
  if (ref) {
    const span = diffDaysYmd(ref.date, latest.date);
    if (span >= 7) {
      trendDeltaKg = Number((latest.trendWeight - ref.trendWeight).toFixed(2));
      trendSpanDays = span;
      weeklyRateKg = Number(((trendDeltaKg / span) * 7).toFixed(2));
    }
  }
  return {
    latestDate: latest.date,
    latestRawWeight: latest.rawWeight,
    latestTrendWeight: latest.trendWeight,
    trendDeltaKg,
    trendSpanDays,
    weeklyRateKg
  };
}

export function evaluatePhaseTimeline({ profile, metaPhase = "s1_s3", phaseStartedAt = "", measures = [], measuresSorted = false, todayYmd = getTodayYmd() }) {
  if (!profile || !profile.configured || typeof profile.weightKg !== "number" || typeof profile.targetWeightKg !== "number") {
    return null;
  }
  const filtered = Array.isArray(measures)
    ? measures.filter(m => m && isValidCalendarDate(m.date) && typeof m.weight === "number" && m.weight > 0)
    : [];
  const chrono = measuresSorted
    ? filtered
    : filtered.sort((a, b) => a.date.localeCompare(b.date));

  const validProfileStart = (typeof profile.startDate === "string" && isValidCalendarDate(profile.startDate)) ? profile.startDate : "";
  const validPhaseStart = (typeof phaseStartedAt === "string" && isValidCalendarDate(phaseStartedAt)) ? phaseStartedAt : "";
  const planStart = validProfileStart || validPhaseStart || (chrono.length ? chrono[0].date : "");
  if (!planStart) return null;
  const phaseStart = validPhaseStart || planStart;

  const daysInPlan = Math.max(0, diffDaysYmd(planStart, todayYmd));
  const weekInPlan = Math.floor(daysInPlan / 7) + 1;
  const daysInPhase = Math.max(0, diffDaysYmd(phaseStart, todayYmd));

  const latest = chrono.length ? chrono[chrono.length - 1] : null;
  const trendSeries = computeWeightTrendSeries(chrono);
  const windowStart = addDaysYmd(todayYmd, -14);
  const inWindow = trendSeries.filter(p => p.date >= windowStart && p.date <= todayYmd);
  // Older weigh-ins say nothing about a current plateau: no trend without two recent ones.
  const latestTrend = inWindow.length >= 2 ? inWindow[inWindow.length - 1] : null;
  const refTrend = inWindow.length >= 2 ? inWindow[0] : null;

  let trendKg = null;
  let trendSpanDays = 0;
  if (latestTrend && refTrend) {
    const span = diffDaysYmd(refTrend.date, latestTrend.date);
    if (span >= 7) {
      trendKg = Number((latestTrend.trendWeight - refTrend.trendWeight).toFixed(1));
      trendSpanDays = span;
    }
  }
  const isPlateau = trendSpanDays >= 10 && trendKg !== null && trendKg > -0.25;
  const targetReached = Boolean(latest && latest.weight <= profile.targetWeightKg + 0.2);
  const midWeight = (profile.weightKg + profile.targetWeightKg) / 2;
  const nearMidway = Boolean(latest && latest.weight <= midWeight + 0.5);
  const trendTxt = trendKg !== null
    ? `${trendKg > 0 ? "+" : ""}${formatDec(trendKg, 1)} kg sur ${trendSpanDays} j`
    : "";

  let nextMilestoneDays = 21;
  let nextMilestoneLabel = "Plateau 1";
  if (metaPhase === "s1_s3") {
    nextMilestoneDays = 21;
    nextMilestoneLabel = "Plateau 1";
  } else if (metaPhase === "plateau1") {
    if (daysInPlan + Math.max(0, 21 - daysInPhase) >= 56) {
      nextMilestoneDays = Math.max(daysInPhase, daysInPhase + Math.max(0, 56 - daysInPlan));
      nextMilestoneLabel = "Diet Break";
    } else {
      nextMilestoneDays = 21;
      nextMilestoneLabel = "Plateau 2";
    }
  } else if (metaPhase === "plateau2") {
    nextMilestoneDays = 21;
    nextMilestoneLabel = "Diet Break";
  } else if (metaPhase === "diet_break") {
    nextMilestoneDays = 14;
    nextMilestoneLabel = "Reprise déficit (Plateau 1)";
  } else if (metaPhase === "reverse") {
    nextMilestoneDays = 7;
    nextMilestoneLabel = "Palier Reverse (+150–200 kcal)";
  }

  let suggestion = null;
  if (targetReached && metaPhase !== "reverse") {
    suggestion = {
      nextPhase: "reverse",
      title: "Objectif de poids atteint",
      reason: `Votre dernière pesée (${formatDec(latest.weight, 1)} kg) atteint votre cible (${formatDec(profile.targetWeightKg, 1)} kg). Passez en Reverse Exit pour stabiliser progressivement.`,
      ctaLabel: "Passer en Reverse Exit",
      urgency: "recommended"
    };
  } else if (metaPhase === "s1_s3" && daysInPhase >= 21) {
    const weeks = Math.floor(daysInPhase / 7);
    const detail = trendTxt
      ? (isPlateau ? ` Tendance récente quasi stable (${trendTxt}) : plateau confirmé.` : ` Tendance récente : ${trendTxt} — si la perte continue, vous pouvez aussi rester en Base 7 j de plus.`)
      : " Vérifiez la tendance lissée sur 14 j avant d'ajuster.";
    suggestion = {
      nextPhase: "plateau1",
      title: `Cap des ${weeks} sem. en phase Base`,
      reason: `Phase S1–S3 active depuis ${daysInPhase} j (${weeks} sem.).${detail}`,
      ctaLabel: "Passer en Plateau 1",
      urgency: isPlateau ? "recommended" : "info"
    };
  } else if (metaPhase === "plateau1") {
    if (daysInPlan >= 56) {
      suggestion = {
        nextPhase: "diet_break",
        title: `Semaine ${weekInPlan} atteinte (fenêtre Diet Break)`,
        reason: `Vous êtes à ${daysInPlan} j de déficit cumulé. Un Diet Break de 7–14 j à maintenance aide à recharger le NEAT et les performances.`,
        ctaLabel: "Passer en Diet Break",
        urgency: "info"
      };
    } else if (daysInPhase >= 21) {
      const weeks = Math.floor(daysInPhase / 7);
      const midTxt = nearMidway ? ` Mi-parcours atteint (~${formatDec(midWeight, 1)} kg).` : "";
      const trTxt = trendTxt ? ` Tendance : ${trendTxt}.` : "";
      suggestion = {
        nextPhase: "plateau2",
        title: `Cap des ${weeks} sem. en Plateau 1`,
        reason: `Phase Plateau 1 active depuis ${daysInPhase} j (${weeks} sem.).${midTxt}${trTxt} Vous pouvez passer au palier Plateau 2 (plancher).`,
        ctaLabel: "Passer en Plateau 2",
        urgency: isPlateau ? "recommended" : "info"
      };
    }
  } else if (metaPhase === "plateau2" && (daysInPhase >= 21 || daysInPlan >= 56)) {
    suggestion = {
      nextPhase: "diet_break",
      title: "Pause métabolique recommandée",
      reason: `Phase plancher depuis ${daysInPhase} j (${daysInPlan} j au total). Envisagez 7–14 j de Diet Break à maintenance pour limiter la fatigue.`,
      ctaLabel: "Passer en Diet Break",
      urgency: "recommended"
    };
  } else if (metaPhase === "diet_break" && daysInPhase >= 10) {
    suggestion = {
      nextPhase: "plateau1",
      title: `Diet Break de ${daysInPhase} j`,
      reason: daysInPhase >= 14
        ? `Vous avez atteint 14 j de maintenance. Vous pouvez reprendre la sèche en Plateau 1.`
        : `Déjà ${daysInPhase} j de Diet Break (fenêtre conseillée : 7–14 j). Préparez la reprise en Plateau 1.`,
      ctaLabel: "Reprendre en Plateau 1",
      urgency: daysInPhase >= 14 ? "recommended" : "info"
    };
  } else if (metaPhase === "reverse" && daysInPhase >= 7) {
    suggestion = {
      nextPhase: null,
      title: "Palier hebdomadaire Reverse Exit",
      reason: `${daysInPhase} j écoulés depuis le début de la phase Reverse. Réduisez votre déficit de 150–200 kcal (ajoutés en glucides) cette semaine.`,
      ctaLabel: "Ouvrir le Calculateur",
      urgency: "info"
    };
  }

  return {
    planStart,
    phaseStart,
    daysInPlan,
    weekInPlan,
    daysInPhase,
    nextMilestoneDays,
    nextMilestoneLabel,
    daysUntilNext: Math.max(0, nextMilestoneDays - daysInPhase),
    trendKg,
    trendSpanDays,
    isPlateau,
    suggestion
  };
}

export function getChartMetricValue(m, metric) {
  if (metric === "lean") return getMeasureLeanKg(m);
  return typeof m[metric] === "number" ? m[metric] : 0;
}

export function computeTargets(prof, phaseId = "s1_s3") {
  if (
    !prof ||
    typeof prof.age !== "number" || !Number.isFinite(prof.age) ||
    typeof prof.heightCm !== "number" || !Number.isFinite(prof.heightCm) ||
    typeof prof.weightKg !== "number" || !Number.isFinite(prof.weightKg) ||
    typeof prof.targetWeightKg !== "number" || !Number.isFinite(prof.targetWeightKg)
  ) {
    return null;
  }
  const phase = getActivePhase(phaseId);
  const leanKg = getProfileLeanKg(prof);
  const useKatch = Boolean(prof.useKatch && leanKg !== null);
  const bmr = useKatch
    ? Math.round(370 + 21.6 * leanKg)
    : Math.round(10 * prof.weightKg + 6.25 * prof.heightCm - 5 * prof.age + (prof.sex === "female" ? -161 : 5));
  const bmrMethod = useKatch ? "Katch-McArdle" : "Mifflin-St Jeor";
  const tdeeAuto = round25(bmr * prof.activity);
  const hasManualTdee = Boolean(prof.tdeeOverride && prof.tdeeOverride >= 1000 && prof.tdeeOverride <= 7000);
  const tdee = hasManualTdee ? Math.round(prof.tdeeOverride) : tdeeAuto;
  const offDays = 7 - prof.trainDays;

  const p = Math.max(40, round5(prof.weightKg * prof.protPerKg));
  const fatFor = (fatMult) => Math.max(30, round5(prof.weightKg * prof.fatPerKg * fatMult));
  const l = fatFor(phase.fatMult);
  // A target below its own macros cannot be followed: it never goes under P + L + the 50 g carb minimum.
  const minKcalFor = (fat) => Math.max(1200, p * 4 + fat * 9 + 50 * 4);
  const baseMin = minKcalFor(fatFor(1));
  const minKcal = minKcalFor(l);

  const baseKcalTrain = Math.max(baseMin, round5(tdee - prof.deficitTrain));
  const baseKcalOff = Math.max(baseMin, round5(tdee - prof.deficitOff));
  const baseKcalAvg = Math.max(baseMin, round5((prof.trainDays * baseKcalTrain + offDays * baseKcalOff) / 7));

  const wantedTrain = round5(phase.useMaintenance ? tdee : tdee - prof.deficitTrain + phase.kcalDelta);
  const wantedOff = round5(phase.useMaintenance ? tdee : tdee - prof.deficitOff + phase.kcalDelta);
  const kcalTrain = Math.max(minKcal, wantedTrain);
  const kcalOff = Math.max(minKcal, wantedOff);
  const kcalAvg = phase.useMaintenance ? Math.max(minKcal, round5(tdee)) : Math.max(minKcal, round5((prof.trainDays * kcalTrain + offDays * kcalOff) / 7));
  const raisedToMacros = minKcal > 1200 && Math.min(wantedTrain, wantedOff) < minKcal;

  const avgDeficit = Math.round(tdee - kcalAvg);
  const trainDeficitEff = Math.round(tdee - kcalTrain);
  const offDeficitEff = Math.round(tdee - kcalOff);

  const gAvg = Math.max(50, round5((kcalAvg - (p * 4) - (l * 9)) / 4));
  const gTrain = Math.max(50, round5((kcalTrain - (p * 4) - (l * 9)) / 4));
  const gOff = Math.max(50, round5((kcalOff - (p * 4) - (l * 9)) / 4));
  const calcKcal = p * 4 + l * 9 + gAvg * 4;
  const pPct = Math.round(((p * 4) / calcKcal) * 100);
  const lPct = Math.round(((l * 9) / calcKcal) * 100);
  const gPct = 100 - pPct - lPct;

  const phaseTag = phase.id !== "s1_s3" ? ` · Phase ${phase.shortLabel}` : "";
  const fmtDelta = (d) => d >= 0 ? `-${formatInt(d)}` : `+${formatInt(Math.abs(d))}`;

  const avg = {
    kcal: kcalAvg, p, l, g: gAvg, deficit: avgDeficit,
    sub: `Déficit moyen ${fmtDelta(avgDeficit)} kcal/j (TDEE ${formatInt(tdee)} kcal)${phaseTag}`
  };
  const train = {
    kcal: kcalTrain, p, l, g: gTrain, deficit: trainDeficitEff,
    sub: `${prof.trainDays}×/sem — écart ${fmtDelta(trainDeficitEff)} kcal/j (glucides majorés)${phaseTag}`
  };
  const off = {
    kcal: kcalOff, p, l, g: gOff, deficit: offDeficitEff,
    sub: `${offDays}×/sem — écart ${fmtDelta(offDeficitEff)} kcal/j (protéines stables)${phaseTag}`
  };

  return {
    bmr, bmrMethod, leanKg, tdee, tdeeAuto, hasManualTdee,
    deficit: avgDeficit, deficitTrain: trainDeficitEff, deficitOff: offDeficitEff,
    kcalAvg, kcalTrain, kcalOff, baseKcalAvg, calcKcal, phase, minKcal, raisedToMacros,
    p, l, g: gAvg, pPct, lPct, gPct,
    trainDays: prof.trainDays, offDays,
    avg, train, off
  };
}

// Only today follows the selected day type; other dates are compared to the weekly average.
export function getTargetForDate(calc, dayType, ymd, todayYmd = getTodayYmd()) {
  if (!calc) return null;
  return ymd === todayYmd ? (calc[dayType] || calc.avg) : calc.avg;
}
