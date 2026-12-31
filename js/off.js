import { formatQtyNumber, parseNullableNumber } from "./utils.js";

const OFF_FIELDS_SEARCH = "code,product_name,product_name_fr,brands,nutriments,serving_size,serving_quantity";
const OFF_FIELDS_PRODUCT =
  "code,product_name,product_name_fr,brands,nutriments,serving_size,serving_quantity,quantity,product_quantity,product_quantity_unit";

export const MAX_SAVED_FOODS = 40;
export const MAX_FOOD_NAME_LEN = 200;
export const MAX_FOOD_BRAND_LEN = 120;
export const MAX_FOOD_CODE_LEN = 64;
export const MAX_FOOD_UNIT_ID_LEN = 40;
export const MAX_FOOD_UNIT_LABEL_LEN = 80;
export const MAX_FOOD_UNITS = 10;

function makeUserError(msg) {
  const e = new Error(msg);
  e.isUserMsg = true;
  return e;
}

export function parseQtyWithUnit(str) {
  if (!str || typeof str !== "string") return null;
  const match = str
    .trim()
    .toLowerCase()
    .match(/(\d+(?:[.,]\d+)?)\s*(ml|cl|dl|l|g|gr|kg)\b/);
  if (!match) return null;
  const val = Number(match[1].replace(",", "."));
  if (!Number.isFinite(val) || val <= 0) return null;
  const rawUnit = match[2];
  if (rawUnit === "l") return { value: val * 1000, unit: "ml", rawLabel: match[0] };
  if (rawUnit === "dl") return { value: val * 100, unit: "ml", rawLabel: match[0] };
  if (rawUnit === "cl") return { value: val * 10, unit: "ml", rawLabel: match[0] };
  if (rawUnit === "kg") return { value: val * 1000, unit: "g", rawLabel: match[0] };
  if (rawUnit === "gr") return { value: val, unit: "g", rawLabel: match[0] };
  return { value: val, unit: rawUnit, rawLabel: match[0] };
}

function getProductUnits(p, n = {}) {
  const pqu = String(p.product_quantity_unit || "")
    .trim()
    .toLowerCase();
  const servingParsed = parseQtyWithUnit(String(p.serving_size || ""));
  const qtyParsed = parseQtyWithUnit(String(p.quantity || ""));

  let baseUnit = "g";
  if (/^(ml|cl|dl|l|litre|liter)$/.test(pqu)) {
    baseUnit = "ml";
  } else if (servingParsed && servingParsed.unit === "ml") {
    baseUnit = "ml";
  } else if (qtyParsed && qtyParsed.unit === "ml" && !(servingParsed && servingParsed.unit === "g")) {
    baseUnit = "ml";
  }

  const units = [];
  if (baseUnit === "ml") {
    units.push({ id: "ml", label: "ml", gramsPerUnit: 1, metricUnit: "ml", defaultQty: 100, isMetric: true });
    units.push({ id: "cl", label: "cl (10 ml)", gramsPerUnit: 10, metricUnit: "ml", defaultQty: 25, isMetric: true });
    units.push({ id: "g", label: "g", gramsPerUnit: 1, metricUnit: "g", defaultQty: 100, isMetric: true });
  } else {
    units.push({ id: "g", label: "g", gramsPerUnit: 1, metricUnit: "g", defaultQty: 100, isMetric: true });
  }

  const rawServingQty = parseNullableNumber(p.serving_quantity);
  const servingQty =
    Number.isFinite(rawServingQty) && rawServingQty > 0 && rawServingQty <= 2000
      ? rawServingQty
      : servingParsed && servingParsed.value <= 2000
        ? servingParsed.value
        : NaN;
  const servingMetric = servingParsed ? servingParsed.unit : baseUnit;

  const sKcal = parseNullableNumber(n["energy-kcal_serving"]);
  const sKj = parseNullableNumber(n["energy-kj_serving"]);
  const validSKcal = Number.isFinite(sKcal) && sKcal >= 0 ? sKcal : Number.isFinite(sKj) && sKj > 0 ? sKj / 4.184 : NaN;
  const safeMacro = (v) => {
    const num = parseNullableNumber(v);
    return Number.isFinite(num) && num >= 0 && num <= 500 ? num : 0;
  };
  const perServing =
    Number.isFinite(validSKcal) && validSKcal >= 0 && validSKcal <= 5000
      ? {
          kcal: validSKcal,
          p: safeMacro(n.proteins_serving),
          l: safeMacro(n.fat_serving),
          g: safeMacro(n.carbohydrates_serving),
        }
      : null;

  if (Number.isFinite(servingQty) && servingQty > 0) {
    const rawLabel = String(p.serving_size || "").trim();
    const label = rawLabel ? `portion (${rawLabel})` : `portion (${formatQtyNumber(servingQty)} ${servingMetric})`;
    units.push({
      id: "portion",
      label,
      gramsPerUnit: servingQty,
      metricUnit: servingMetric,
      defaultQty: 1,
      isMetric: false,
    });
  } else if (perServing) {
    const rawLabel = String(p.serving_size || "").trim();
    const label = rawLabel ? `portion (${rawLabel})` : "portion";
    units.push({
      id: "portion",
      label,
      gramsPerUnit: null,
      perServing,
      metricUnit: baseUnit,
      defaultQty: 1,
      isMetric: false,
    });
  }

  const pqNum = parseNullableNumber(p.product_quantity);
  let packQty = NaN;
  let packMetric = baseUnit;
  let packLabel = "";
  if (qtyParsed && qtyParsed.value > 0 && qtyParsed.value <= 2500) {
    packQty = qtyParsed.value;
    packMetric = qtyParsed.unit;
    packLabel = String(p.quantity || "").trim() || `${formatQtyNumber(packQty)} ${packMetric}`;
  } else if (Number.isFinite(pqNum) && pqNum > 0 && pqNum <= 2500) {
    packQty = pqNum;
    packMetric = /^(ml|cl|l)$/.test(pqu) ? "ml" : "g";
    if (pqu === "l") packQty = pqNum * 1000;
    if (pqu === "cl") packQty = pqNum * 10;
    packLabel = `${formatQtyNumber(packQty)} ${packMetric}`;
  }
  if (
    Number.isFinite(packQty) &&
    packQty > 0 &&
    packQty <= 2500 &&
    !(Number.isFinite(servingQty) && Math.abs(packQty - servingQty) < 1) &&
    !(Math.abs(packQty - 100) < 0.01 && packMetric === baseUnit)
  ) {
    units.push({
      id: "pack",
      label: `emballage (${packLabel})`,
      gramsPerUnit: packQty,
      metricUnit: packMetric,
      defaultQty: 1,
      isMetric: false,
    });
  }

  return units;
}

export function computeFoodMacros(item, unitObj, qty) {
  const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
  if (unitObj?.perServing) {
    return {
      kcal: Math.round(unitObj.perServing.kcal * safeQty),
      prot: Math.round(unitObj.perServing.p * safeQty * 10) / 10,
      fat: Math.round(unitObj.perServing.l * safeQty * 10) / 10,
      carb: Math.round(unitObj.perServing.g * safeQty * 10) / 10,
      equivMetric: null,
    };
  }
  const grams = safeQty * (unitObj ? unitObj.gramsPerUnit : 1);
  const factor = grams / 100;
  return {
    kcal: Math.round(item.kcal100 * factor),
    prot: Math.round(item.prot100 * factor * 10) / 10,
    fat: Math.round(item.fat100 * factor * 10) / 10,
    carb: Math.round(item.carb100 * factor * 10) / 10,
    equivMetric: `${formatQtyNumber(grams)} ${unitObj ? unitObj.metricUnit : "g"}`,
  };
}

export function normalizeOffProduct(p) {
  if (!p || typeof p !== "object") return null;
  const name = String(p.product_name_fr || p.product_name || "").trim();
  if (!name) return null;
  const n = p.nutriments && typeof p.nutriments === "object" ? p.nutriments : {};
  let kcal100 = parseNullableNumber(n["energy-kcal_100g"]);
  if (!Number.isFinite(kcal100) || kcal100 < 0) {
    const kj100 = parseNullableNumber(n["energy-kj_100g"]);
    kcal100 = Number.isFinite(kj100) && kj100 > 0 ? kj100 / 4.184 : NaN;
  }
  if (!Number.isFinite(kcal100) || kcal100 < 0 || kcal100 > 1000) return null;
  let brand = "";
  if (Array.isArray(p.brands)) {
    brand = p.brands
      .map((b) =>
        String(b)
          .replace(/^[a-z]{2}:/, "")
          .trim(),
      )
      .filter(Boolean)
      .slice(0, 2)
      .join(", ");
  } else if (typeof p.brands === "string") {
    brand = p.brands
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(", ");
  }
  const safeNum = (v) => {
    const num = parseNullableNumber(v);
    return Number.isFinite(num) && num >= 0 && num <= 100 ? num : 0;
  };
  const units = getProductUnits(p, n);
  return {
    code: String(p.code || ""),
    name,
    brand,
    kcal100,
    prot100: safeNum(n.proteins_100g),
    fat100: safeNum(n.fat_100g),
    carb100: safeNum(n.carbohydrates_100g),
    units,
  };
}

export function foodIdentityKey(item) {
  if (!item || typeof item !== "object") return "";
  const code = String(item.code || "").trim();
  if (code) return `ean:${code}`;
  const name = String(item.name || "")
    .trim()
    .toLowerCase();
  const brand = String(item.brand || "")
    .trim()
    .toLowerCase();
  return name ? `txt:${name}|${brand}` : "";
}

export function normalizeSavedFood(raw, { strict = false } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const rawName = String(raw.name || "").trim();
  if (!rawName) return null;
  const rawBrand = String(raw.brand || "").trim();
  const rawCode = String(raw.code || "").trim();
  if (strict) {
    if (rawName.length > MAX_FOOD_NAME_LEN) {
      throw new Error(`Nom d'aliment trop long (max ${MAX_FOOD_NAME_LEN} caractères).`);
    }
    if (rawBrand.length > MAX_FOOD_BRAND_LEN) {
      throw new Error(`Marque d'aliment trop longue (max ${MAX_FOOD_BRAND_LEN} caractères).`);
    }
    if (rawCode.length > MAX_FOOD_CODE_LEN) {
      throw new Error(`Code-barres d'aliment trop long (max ${MAX_FOOD_CODE_LEN} caractères).`);
    }
    if (Array.isArray(raw.units) && raw.units.length > MAX_FOOD_UNITS) {
      throw new Error(`Trop d'unités sur un aliment enregistré (max ${MAX_FOOD_UNITS}).`);
    }
  }
  const name = rawName.slice(0, MAX_FOOD_NAME_LEN);
  const brand = rawBrand.slice(0, MAX_FOOD_BRAND_LEN);
  const code = rawCode.slice(0, MAX_FOOD_CODE_LEN);
  const kcal100 = Number(raw.kcal100);
  if (!Number.isFinite(kcal100) || kcal100 < 0 || kcal100 > 1000) return null;
  const safeMacro100 = (v) => {
    const num = Number(v);
    return Number.isFinite(num) && num >= 0 && num <= 100 ? num : 0;
  };
  let units = Array.isArray(raw.units)
    ? raw.units
        .filter((u) => u && typeof u.id === "string" && typeof u.label === "string")
        .slice(0, MAX_FOOD_UNITS)
        .map((u) => {
          const uId = u.id.trim();
          const uLabel = u.label.trim();
          if (strict) {
            if (uId.length > MAX_FOOD_UNIT_ID_LEN) {
              throw new Error(`Identifiant d'unité trop long (max ${MAX_FOOD_UNIT_ID_LEN} caractères).`);
            }
            if (uLabel.length > MAX_FOOD_UNIT_LABEL_LEN) {
              throw new Error(`Libellé d'unité trop long (max ${MAX_FOOD_UNIT_LABEL_LEN} caractères).`);
            }
          }
          const clean = {
            id: uId.slice(0, MAX_FOOD_UNIT_ID_LEN),
            label: uLabel.slice(0, MAX_FOOD_UNIT_LABEL_LEN),
            gramsPerUnit: u.gramsPerUnit === null || u.gramsPerUnit === undefined ? null : Number(u.gramsPerUnit),
            metricUnit: u.metricUnit === "ml" ? "ml" : "g",
            defaultQty: Number.isFinite(Number(u.defaultQty)) && Number(u.defaultQty) > 0 ? Number(u.defaultQty) : 100,
            isMetric: Boolean(u.isMetric),
          };
          if (u.perServing && typeof u.perServing === "object" && Number.isFinite(Number(u.perServing.kcal))) {
            clean.perServing = {
              kcal: Math.max(0, Number(u.perServing.kcal)),
              p: Math.max(0, Number(u.perServing.p || 0)),
              l: Math.max(0, Number(u.perServing.l || 0)),
              g: Math.max(0, Number(u.perServing.g || 0)),
            };
          }
          return clean;
        })
    : [];
  if (!units.length) {
    units = [{ id: "g", label: "g", gramsPerUnit: 1, metricUnit: "g", defaultQty: 100, isMetric: true }];
  }
  return {
    code,
    name,
    brand,
    kcal100,
    prot100: safeMacro100(raw.prot100),
    fat100: safeMacro100(raw.fat100),
    carb100: safeMacro100(raw.carb100),
    units,
    favorite: Boolean(raw.favorite),
    lastUsedAt: Number.isFinite(Number(raw.lastUsedAt)) ? Number(raw.lastUsedAt) : 0,
  };
}

function sortAndCapSavedFoods(list) {
  const sorted = [...list].sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return (b.lastUsedAt || 0) - (a.lastUsedAt || 0);
  });
  const favorites = sorted.filter((x) => x.favorite);
  const recents = sorted.filter((x) => !x.favorite);
  return [...favorites, ...recents].slice(0, Math.max(MAX_SAVED_FOODS, favorites.length));
}

export function upsertSavedFood(list, item, opts = {}) {
  const key = foodIdentityKey(item);
  if (!key) return Array.isArray(list) ? list : [];
  const base = Array.isArray(list) ? list.filter((x) => foodIdentityKey(x) !== key) : [];
  const existing = Array.isArray(list) ? list.find((x) => foodIdentityKey(x) === key) : null;
  const now = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const normalized = normalizeSavedFood({
    ...item,
    favorite: opts.favorite !== undefined ? Boolean(opts.favorite) : Boolean(existing?.favorite),
    lastUsedAt: opts.touch === false && existing ? existing.lastUsedAt : now,
  });
  if (!normalized) return base;
  return sortAndCapSavedFoods([normalized, ...base]);
}

export function toggleFavoriteFood(list, item, nowMs = Date.now()) {
  const key = foodIdentityKey(item);
  if (!key) return Array.isArray(list) ? list : [];
  const existing = Array.isArray(list) ? list.find((x) => foodIdentityKey(x) === key) : null;
  const nextFav = !existing?.favorite;
  return upsertSavedFood(list, item, { favorite: nextFav, nowMs });
}

export function removeSavedFood(list, key) {
  if (!Array.isArray(list)) return [];
  return list.filter((x) => foodIdentityKey(x) !== key);
}

async function fetchJsonWithTimeout(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function searchOpenFoodFacts(query, cacheMap) {
  const q = String(query || "").trim();
  if (!q) return { items: [], fromCache: false, isBarcode: false };
  const isBarcode = /^\d{8,14}$/.test(q);
  const cacheKey = q.toLowerCase();
  if (cacheMap?.has(cacheKey)) {
    return { items: cacheMap.get(cacheKey), fromCache: true, isBarcode };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw makeUserError("Hors ligne — utilisez vos favoris ci-dessous ou la saisie manuelle.");
  }

  let items = [];
  if (isBarcode) {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(q)}.json?fields=${OFF_FIELDS_PRODUCT}`;
    const res = await fetchJsonWithTimeout(url, 8000);
    if (res.status === 429) throw makeUserError("Limite Open Food Facts atteinte (patientez 1 min).");
    if (res.status === 404) {
      items = [];
    } else if (!res.ok) {
      throw makeUserError(`Service indisponible (HTTP ${res.status}).`);
    } else {
      const data = await res.json();
      if (data && data.status === 1 && data.product) {
        const norm = normalizeOffProduct(data.product);
        if (norm) items = [norm];
      }
    }
  } else {
    let loaded = false;
    try {
      const searchQ = `${q} countries:"en:france"`;
      const url1 = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(searchQ)}&langs=fr&page_size=8&page=1&fields=${OFF_FIELDS_SEARCH}`;
      const res1 = await fetchJsonWithTimeout(url1, 8000);
      if (res1.status === 429) throw makeUserError("Limite Open Food Facts atteinte (patientez 1 min).");
      if (res1.ok) {
        const d1 = await res1.json();
        const hits = Array.isArray(d1.hits) ? d1.hits : [];
        items = hits.map(normalizeOffProduct).filter(Boolean).slice(0, 6);
        loaded = true;
      }
    } catch (err) {
      if ((err && err.name === "AbortError") || err?.isUserMsg) throw err;
    }
    if (!loaded) {
      const url2 = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&lc=fr&cc=fr&page_size=8&fields=${OFF_FIELDS_PRODUCT}`;
      const res2 = await fetchJsonWithTimeout(url2, 8000);
      if (res2.status === 429) throw makeUserError("Limite Open Food Facts atteinte (patientez 1 min).");
      if (!res2.ok) throw makeUserError(`Service indisponible (HTTP ${res2.status}).`);
      const d2 = await res2.json();
      const prods = Array.isArray(d2.products) ? d2.products : [];
      items = prods.map(normalizeOffProduct).filter(Boolean).slice(0, 6);
    }
  }
  if (cacheMap) cacheMap.set(cacheKey, items);
  return { items, fromCache: false, isBarcode };
}
