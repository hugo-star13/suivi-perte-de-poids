import { breakfastRotations, mainBatches, snackRotations } from "./recipes.js";
import { addDaysYmd, getTodayYmd } from "./utils.js";

/**
 * Generates strictly fictional, non-personal demo data relative to today
 * so users can preview the full interface before entering real data.
 */
export function createDemoSnapshot(todayYmd = getTodayYmd()) {
  const profile = {
    configured: true,
    sex: "male",
    age: 32,
    heightCm: 178,
    weightKg: 84.0,
    targetWeightKg: 78.0,
    bodyFatPct: 21.0,
    musclePct: 41.5,
    leanMassKg: 66.4,
    useKatch: true,
    activity: 1.55,
    tdeeOverride: null,
    trainDays: 3,
    deficitTrain: 375,
    deficitOff: 625,
    protPerKg: 2.0,
    fatPerKg: 0.8,
    startDate: addDaysYmd(todayYmd, -21),
  };

  // 21 days of realistic progressive measurements (water noise + downward fat trend)
  const weightDeltas = [
    0.0, -0.1, -0.2, 0.1, -0.3, -0.4, -0.3, -0.5, -0.7, -0.6, -0.8, -1.0, -0.9, -1.1, -1.3, -1.2, -1.5, -1.7, -1.8,
    -2.0, -2.2,
  ];
  const measures = weightDeltas.map((dw, idx) => {
    const offset = idx - 20; // -20..0
    const date = addDaysYmd(todayYmd, offset);
    const weight = Number((84.0 + dw).toFixed(1));
    const hasBio = idx % 2 === 0 || idx === 20;
    const fat = hasBio ? Number((21.0 - (idx * 1.7) / 20).toFixed(1)) : 0;
    const lean = hasBio ? Number((weight * (1 - fat / 100)).toFixed(1)) : 0;
    const muscle = hasBio ? Number((41.5 + (idx * 1.1) / 20).toFixed(1)) : 0;
    const water = hasBio ? Number((57.2 + (idx * 1.1) / 20).toFixed(1)) : 0;
    return {
      id: `demo_m_${idx}`,
      date,
      weight,
      fat,
      muscle,
      lean,
      water,
    };
  });

  // 14 days of realistic meals (rotation 0 plan meals + occasional small extras)
  const bf = breakfastRotations[0];
  const sn = snackRotations[0];
  const aL = mainBatches[0].lunch;
  const aD = mainBatches[0].dinner;
  const bL = mainBatches[1].lunch;
  const bD = mainBatches[1].dinner;

  const extrasByOffset = {
    "-12": {
      name: "Carrés chocolat noir 70 % (20 g)",
      kcal: 112,
      p: 2,
      l: 8,
      g: 7,
    },
    "-9": {
      name: "Café latte demi-écrémé (250 ml)",
      kcal: 92,
      p: 6,
      l: 3,
      g: 10,
    },
    "-6": {
      name: "Part de gâteau maison (écart)",
      kcal: 310,
      p: 5,
      l: 14,
      g: 41,
    },
    "-3": { name: "Banane fraîche (120 g)", kcal: 107, p: 1, l: 0, g: 27 },
    "-1": { name: "Amandes grillées (20 g)", kcal: 118, p: 4, l: 10, g: 4 },
    0: { name: "Carrés chocolat noir 70 % (15 g)", kcal: 84, p: 1, l: 6, g: 5 },
  };

  const meals = [];
  for (let offset = -13; offset <= 0; offset++) {
    const date = addDaysYmd(todayYmd, offset);
    const useLotA = Math.abs(offset) % 7 < 3;
    const lunch = useLotA ? aL : bL;
    const dinner = useLotA ? aD : bD;
    const dayIdx = offset + 13;

    meals.push({
      id: `demo_ml_${dayIdx}_bf`,
      date,
      name: `Petit-déj — ${bf.name}`,
      kcal: bf.macros.kcal,
      p: bf.macros.p,
      l: bf.macros.l,
      g: bf.macros.g,
      source: "plan",
    });
    meals.push({
      id: `demo_ml_${dayIdx}_l`,
      date,
      name: `${useLotA ? "Lot A" : "Lot B"} Déjeuner — ${lunch.title}`,
      kcal: lunch.macros.kcal,
      p: lunch.macros.p,
      l: lunch.macros.l,
      g: lunch.macros.g,
      source: "plan",
    });
    meals.push({
      id: `demo_ml_${dayIdx}_sn`,
      date,
      name: `Collation — ${sn.name}`,
      kcal: sn.macros.kcal,
      p: sn.macros.p,
      l: sn.macros.l,
      g: sn.macros.g,
      source: "plan",
    });
    // Leave today's dinner unlogged so dashboard shows live daily progress
    if (offset < 0) {
      meals.push({
        id: `demo_ml_${dayIdx}_d`,
        date,
        name: `${useLotA ? "Lot A" : "Lot B"} Dîner — ${dinner.title}`,
        kcal: dinner.macros.kcal,
        p: dinner.macros.p,
        l: dinner.macros.l,
        g: dinner.macros.g,
        source: "plan",
      });
    }
    const extra = extrasByOffset[String(offset)];
    if (extra) {
      meals.push({
        id: `demo_ml_${dayIdx}_ex`,
        date,
        name: extra.name,
        kcal: extra.kcal,
        p: extra.p,
        l: extra.l,
        g: extra.g,
        source: "extra",
      });
    }
  }

  const checkedSteps = {
    s1: true,
    s2: true,
    s3_0: true,
    s3_1: true,
    s3_2: true,
    s3_3: true,
    s4_0: true,
    s4_1: true,
  };

  const nowMs = Date.now();
  const savedFoods = [
    {
      code: "demo_choc70",
      name: "Chocolat noir 70 %",
      brand: "Démo",
      kcal100: 560,
      prot100: 8,
      fat100: 41,
      carb100: 33,
      units: [
        {
          id: "g",
          label: "g",
          gramsPerUnit: 1,
          metricUnit: "g",
          defaultQty: 20,
          isMetric: true,
        },
        {
          id: "portion",
          label: "portion (2 carrés · 20 g)",
          gramsPerUnit: 20,
          metricUnit: "g",
          defaultQty: 1,
          isMetric: false,
        },
      ],
      favorite: true,
      lastUsedAt: nowMs - 1000,
    },
    {
      code: "demo_banane",
      name: "Banane fraîche",
      brand: "Démo",
      kcal100: 89,
      prot100: 1.1,
      fat100: 0.3,
      carb100: 22.8,
      units: [
        {
          id: "g",
          label: "g",
          gramsPerUnit: 1,
          metricUnit: "g",
          defaultQty: 120,
          isMetric: true,
        },
        {
          id: "portion",
          label: "portion (1 moyenne · 120 g)",
          gramsPerUnit: 120,
          metricUnit: "g",
          defaultQty: 1,
          isMetric: false,
        },
      ],
      favorite: true,
      lastUsedAt: nowMs - 2500,
    },
    {
      code: "demo_boisson_amande",
      name: "Boisson amande sans sucre",
      brand: "Démo",
      kcal100: 15,
      prot100: 0.5,
      fat100: 1.2,
      carb100: 0.2,
      units: [
        {
          id: "ml",
          label: "ml",
          gramsPerUnit: 1,
          metricUnit: "ml",
          defaultQty: 200,
          isMetric: true,
        },
        {
          id: "cl",
          label: "cl (10 ml)",
          gramsPerUnit: 10,
          metricUnit: "ml",
          defaultQty: 25,
          isMetric: true,
        },
        {
          id: "g",
          label: "g",
          gramsPerUnit: 1,
          metricUnit: "g",
          defaultQty: 200,
          isMetric: true,
        },
        {
          id: "portion",
          label: "portion (1 verre · 250 ml)",
          gramsPerUnit: 250,
          metricUnit: "ml",
          defaultQty: 1,
          isMetric: false,
        },
      ],
      favorite: true,
      lastUsedAt: nowMs - 3000,
    },
  ];

  return {
    profile,
    dayType: "avg",
    metaPhase: "s1_s3",
    phaseStartedAt: addDaysYmd(todayYmd, -21),
    rotationIdx: 0,
    meals,
    measures,
    checkedSteps,
    savedFoods,
    lastBackupIso: "",
    isDemoMode: true,
  };
}
