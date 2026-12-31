import { round5, round25, formatInt, getTodayYmd, isValidCalendarDate, parseOptionalBound } from "./utils.js";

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
  fatPerKg: 0.8
};

export const VALID_ACTIVITIES = [1.2, 1.375, 1.55, 1.6, 1.725];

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

export function validateProfile(raw, requireConfiguredFlag = false) {
  if (!raw || typeof raw !== "object") throw new Error("Profil invalide.");
  const sex = raw.sex === "female" ? "female" : raw.sex === "male" ? "male" : null;
  if (!sex) throw new Error("Sexe invalide.");
  const mustHaveBio = Boolean(requireConfiguredFlag || raw.configured);

  const ageRaw = parseOptionalBound(raw.age, 14, 100, "Âge (ans)");
  const heightRaw = parseOptionalBound(raw.heightCm, 120, 240, "Taille (cm)");
  const weightKg = parseOptionalBound(raw.weightKg, 30, 300, "Poids (kg)");
  const targetWeightKg = parseOptionalBound(raw.targetWeightKg, 30, 300, "Poids cible (kg)");

  if (mustHaveBio) {
    if (ageRaw === null) throw new Error("Âge requis (14–100 ans).");
    if (heightRaw === null) throw new Error("Taille requise (120–240 cm).");
    if (weightKg === null) throw new Error("Poids actuel requis (30–300 kg).");
    if (targetWeightKg === null) throw new Error("Poids cible requis (30–300 kg).");
  }

  const bodyFatPct = parseOptionalBound(raw.bodyFatPct, 3, 65, "Masse grasse (%)");
  const musclePct = parseOptionalBound(raw.musclePct, 5, 95, "Masse musculaire (%)");

  const leanMassKg = parseOptionalBound(raw.leanMassKg, 20, 200, "Masse maigre (kg)");
  if (leanMassKg !== null && weightKg !== null && leanMassKg >= weightKg) {
    throw new Error("Masse maigre hors bornes (20–200 kg, inférieure au poids).");
  }

  const activity = Number(raw.activity);
  if (!VALID_ACTIVITIES.some(v => Math.abs(v - activity) < 0.0001)) throw new Error("Niveau d'activité invalide.");

  const tdeeRaw = parseOptionalBound(raw.tdeeOverride, 1000, 7000, "TDEE manuel (kcal)");
  const tdeeOverride = tdeeRaw === null ? null : Math.round(tdeeRaw);

  const trainDays = Number(raw.trainDays);
  if (!Number.isFinite(trainDays) || trainDays < 0 || trainDays > 7 || !Number.isInteger(trainDays)) {
    throw new Error("Séances/semaine invalides (0–7).");
  }

  let legacyTrain = DEFAULT_PROFILE.deficitTrain;
  let legacyOff = DEFAULT_PROFILE.deficitOff;
  if (raw.deficit !== undefined && raw.deficit !== null && String(raw.deficit).trim() !== "") {
    const baseDef = Number(raw.deficit);
    const delta = Number(raw.cycleDelta || 0);
    if (!Number.isFinite(baseDef) || baseDef < 0 || baseDef > 1200) {
      throw new Error("Déficit hors bornes (0–1200 kcal).");
    }
    if (!Number.isFinite(delta) || delta < 0 || delta > 300) {
      throw new Error("Modulation hors bornes (0–300 kcal).");
    }
    legacyTrain = Math.max(0, Math.min(1200, Math.round(baseDef - delta)));
    legacyOff = Math.max(0, Math.min(1200, Math.round(baseDef + delta)));
  }

  const hasDefTrain = raw.deficitTrain !== undefined && raw.deficitTrain !== null && String(raw.deficitTrain).trim() !== "";
  const hasDefOff = raw.deficitOff !== undefined && raw.deficitOff !== null && String(raw.deficitOff).trim() !== "";
  const deficitTrain = hasDefTrain ? Number(raw.deficitTrain) : legacyTrain;
  const deficitOff = hasDefOff ? Number(raw.deficitOff) : legacyOff;
  if (!Number.isFinite(deficitTrain) || deficitTrain < 0 || deficitTrain > 1200) {
    throw new Error("Déficit Jour Training hors bornes (0–1200 kcal).");
  }
  if (!Number.isFinite(deficitOff) || deficitOff < 0 || deficitOff > 1200) {
    throw new Error("Déficit Jour Off hors bornes (0–1200 kcal).");
  }

  const protPerKg = Number(raw.protPerKg);
  if (!Number.isFinite(protPerKg) || protPerKg < 1.2 || protPerKg > 2.8) throw new Error("Protéines hors bornes (1,2–2,8 g/kg).");
  const fatPerKg = Number(raw.fatPerKg);
  if (!Number.isFinite(fatPerKg) || fatPerKg < 0.5 || fatPerKg > 1.5) throw new Error("Lipides hors bornes (0,5–1,5 g/kg).");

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
    fatPerKg
  };
}

export function validateMeasureEntry(m, idx = 0) {
  if (!m || typeof m.date !== "string" || !isValidCalendarDate(m.date)) {
    throw new Error(`Date calendaire invalide sur la mesure #${idx + 1}.`);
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
    id: typeof m.id === "string" && m.id.trim() ? m.id.trim() : `m_${m.date}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
    date: m.date,
    weight,
    fat,
    muscle,
    lean,
    water
  };
}

export function validateMealEntry(m, idx = 0) {
  if (!m || typeof m.name !== "string" || !m.name.trim()) {
    throw new Error(`Repas #${idx + 1} sans nom.`);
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
  const id = (typeof m.id === "string" && m.id.trim())
    ? m.id.trim()
    : `ml_${dateStr}_${idx}_${Math.random().toString(36).slice(2, 7)}`;
  return { id, date: dateStr, name: m.name.trim(), kcal, p, l, g, source };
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

  const baseKcalTrain = Math.max(1200, round5(tdee - prof.deficitTrain));
  const baseKcalOff = Math.max(1200, round5(tdee - prof.deficitOff));
  const baseKcalAvg = Math.max(1200, round5((prof.trainDays * baseKcalTrain + offDays * baseKcalOff) / 7));

  const kcalTrain = phase.useMaintenance ? Math.max(1200, round5(tdee)) : Math.max(1200, round5(tdee - prof.deficitTrain + phase.kcalDelta));
  const kcalOff = phase.useMaintenance ? Math.max(1200, round5(tdee)) : Math.max(1200, round5(tdee - prof.deficitOff + phase.kcalDelta));
  const kcalAvg = phase.useMaintenance ? Math.max(1200, round5(tdee)) : Math.max(1200, round5((prof.trainDays * kcalTrain + offDays * kcalOff) / 7));

  const avgDeficit = Math.round(tdee - kcalAvg);
  const trainDeficitEff = Math.round(tdee - kcalTrain);
  const offDeficitEff = Math.round(tdee - kcalOff);

  const p = Math.max(40, round5(prof.weightKg * prof.protPerKg));
  const l = Math.max(30, round5(prof.weightKg * prof.fatPerKg * phase.fatMult));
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
    kcalAvg, baseKcalAvg, calcKcal, phase,
    p, l, g: gAvg, pPct, lPct, gPct,
    trainDays: prof.trainDays, offDays,
    avg, train, off
  };
}
