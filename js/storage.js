import { getTodayYmd, isValidCalendarDate, dedupeEntriesById } from "./utils.js";
import {
  DEFAULT_PROFILE,
  META_PHASES,
  validateProfile,
  validateMeasureEntry,
  validateMealEntry
} from "./calculator.js";
import { normalizeSavedFood } from "./off.js";

export const STORAGE_KEYS = {
  profile: "seche_profile",
  dayType: "seche_day_type",
  metaPhase: "seche_meta_phase",
  phaseStartedAt: "seche_phase_started_at",
  phaseSuggestDismissed: "seche_phase_suggest_dismissed",
  rotation: "seche_rot",
  meals: "seche_meals",
  measures: "seche_measures",
  checkedSteps: "seche_batch_chk",
  savedFoods: "seche_food_favorites",
  lastBackup: "seche_last_backup",
  theme: "seche_theme",
  demoMode: "seche_demo_mode",
  backupRemindDismissedAt: "seche_backup_remind_dismissed",
  gistToken: "seche_gist_token",
  gistId: "seche_gist_id"
};

export const SYNC_STORAGE_KEYS = new Set([
  STORAGE_KEYS.profile,
  STORAGE_KEYS.dayType,
  STORAGE_KEYS.metaPhase,
  STORAGE_KEYS.phaseStartedAt,
  STORAGE_KEYS.rotation,
  STORAGE_KEYS.meals,
  STORAGE_KEYS.measures,
  STORAGE_KEYS.checkedSteps,
  STORAGE_KEYS.savedFoods,
  STORAGE_KEYS.lastBackup,
  STORAGE_KEYS.theme,
  STORAGE_KEYS.demoMode
]);

const WIPE_STORAGE_KEYS = [
  STORAGE_KEYS.profile,
  STORAGE_KEYS.dayType,
  STORAGE_KEYS.metaPhase,
  STORAGE_KEYS.phaseStartedAt,
  STORAGE_KEYS.phaseSuggestDismissed,
  STORAGE_KEYS.rotation,
  STORAGE_KEYS.meals,
  STORAGE_KEYS.measures,
  STORAGE_KEYS.checkedSteps,
  STORAGE_KEYS.savedFoods,
  STORAGE_KEYS.lastBackup,
  STORAGE_KEYS.theme,
  STORAGE_KEYS.demoMode,
  STORAGE_KEYS.backupRemindDismissedAt,
  STORAGE_KEYS.gistToken,
  STORAGE_KEYS.gistId
];

const IDB_NAME = "suivi_poids_db";
const IDB_STORE = "kv";
const IDB_KEY = "snapshot_v1";

export const MAX_BACKUP_BYTES = 2 * 1024 * 1024; // 2 MiB
export const MAX_BACKUP_MEALS = 10000;
export const MAX_BACKUP_MEASURES = 5000;
export const MAX_BACKUP_CHECKED_STEPS = 500;
export const MAX_STEP_KEY_LEN = 120;
export const MAX_BACKUP_SAVED_FOODS = 200;

export function getUtf8ByteLength(text) {
  const str = String(text || "");
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length;
}

export function safeStorageGet(key) {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

export function safeStorageGetJson(key, fallback) {
  const raw = safeStorageGet(key);
  if (raw === null) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch (_) {
    return fallback;
  }
}

export function safeStorageSet(key, value) {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(key, value);
    return true;
  } catch (_) {
    return false;
  }
}

export function safeStorageRemove(key) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(key);
  } catch (_) {}
}

export function getAllWipeKeys() {
  return [...WIPE_STORAGE_KEYS];
}

export function loadInitialProfile() {
  const saved = safeStorageGetJson(STORAGE_KEYS.profile, null);
  if (!saved) return { ...DEFAULT_PROFILE };
  try {
    return validateProfile(saved, false);
  } catch (_) {
    return { ...DEFAULT_PROFILE };
  }
}

export function loadInitialDayType() {
  const dt = safeStorageGet(STORAGE_KEYS.dayType);
  return (dt === "avg" || dt === "train" || dt === "off") ? dt : "avg";
}

export function loadInitialMetaPhase() {
  const ph = safeStorageGet(STORAGE_KEYS.metaPhase);
  return META_PHASES[ph] ? ph : "s1_s3";
}

export function loadInitialPhaseStartedAt() {
  const val = safeStorageGet(STORAGE_KEYS.phaseStartedAt) || "";
  return isValidCalendarDate(val) ? val : "";
}

export function loadInitialRotationIdx() {
  return Math.max(0, Math.floor(Number(safeStorageGet(STORAGE_KEYS.rotation) || 0) || 0));
}

export function loadInitialMeals() {
  const saved = safeStorageGetJson(STORAGE_KEYS.meals, []);
  if (!Array.isArray(saved)) return [];
  const out = [];
  saved.forEach((m, idx) => {
    try { out.push(validateMealEntry(m, idx)); } catch (_) {}
  });
  return dedupeEntriesById(out, "ml");
}

export function loadInitialMeasures() {
  const saved = safeStorageGetJson(STORAGE_KEYS.measures, []);
  if (!Array.isArray(saved)) return [];
  const out = [];
  saved.forEach((m, idx) => {
    try { out.push(validateMeasureEntry(m, idx)); } catch (_) {}
  });
  return dedupeEntriesById(out, "m");
}

export function loadInitialSteps() {
  const saved = safeStorageGetJson(STORAGE_KEYS.checkedSteps, {});
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  const clean = {};
  Object.keys(saved).forEach(k => { if (typeof saved[k] === "boolean") clean[k] = saved[k]; });
  return clean;
}

export function loadInitialSavedFoods() {
  const saved = safeStorageGetJson(STORAGE_KEYS.savedFoods, []);
  if (!Array.isArray(saved)) return [];
  return saved.map(normalizeSavedFood).filter(Boolean);
}

export function loadLastBackupIso() {
  return safeStorageGet(STORAGE_KEYS.lastBackup) || "";
}

export function loadDemoModeFlag() {
  return safeStorageGet(STORAGE_KEYS.demoMode) === "1";
}

export function persistAllState(state) {
  const failedKeys = [];
  const trySet = (key, value) => {
    if (!safeStorageSet(key, value)) {
      failedKeys.push(key);
    }
  };
  trySet(STORAGE_KEYS.profile, JSON.stringify(state.profile));
  trySet(STORAGE_KEYS.dayType, state.dayType);
  trySet(STORAGE_KEYS.metaPhase, state.metaPhase);
  if (state.phaseStartedAt && isValidCalendarDate(state.phaseStartedAt)) {
    trySet(STORAGE_KEYS.phaseStartedAt, state.phaseStartedAt);
  } else {
    safeStorageRemove(STORAGE_KEYS.phaseStartedAt);
  }
  trySet(STORAGE_KEYS.rotation, String(state.rotationIdx));
  trySet(STORAGE_KEYS.meals, JSON.stringify(state.meals));
  trySet(STORAGE_KEYS.measures, JSON.stringify(state.measures));
  trySet(STORAGE_KEYS.checkedSteps, JSON.stringify(state.checkedSteps));
  trySet(STORAGE_KEYS.savedFoods, JSON.stringify(state.savedFoods || []));
  if (state.isDemoMode) {
    trySet(STORAGE_KEYS.demoMode, "1");
  } else {
    safeStorageRemove(STORAGE_KEYS.demoMode);
  }
  if (state.lastBackupIso) {
    trySet(STORAGE_KEYS.lastBackup, state.lastBackupIso);
  } else {
    safeStorageRemove(STORAGE_KEYS.lastBackup);
  }
  // Never store tokens or passphrases in IndexedDB backup mirror
  if (!state.isDemoMode) {
    syncStateToIdb({
      profile: state.profile,
      dayType: state.dayType,
      metaPhase: state.metaPhase,
      phaseStartedAt: state.phaseStartedAt || "",
      rotationIdx: state.rotationIdx,
      meals: state.meals,
      measures: state.measures,
      checkedSteps: state.checkedSteps,
      savedFoods: state.savedFoods || [],
      lastBackupIso: state.lastBackupIso || ""
    });
  }
  return {
    ok: failedKeys.length === 0,
    failedKeys
  };
}

function openIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open error"));
  });
}

export async function syncStateToIdb(snapshot) {
  try {
    const db = await openIdb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(snapshot, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch (_) {
    return false;
  }
}

function isLocalStateEmpty() {
  const curProfile = loadInitialProfile();
  const curMeals = loadInitialMeals();
  const curMeasures = loadInitialMeasures();
  const curSaved = loadInitialSavedFoods();
  return (
    !curProfile.configured &&
    curMeals.length === 0 &&
    curMeasures.length === 0 &&
    curSaved.length === 0 &&
    !loadDemoModeFlag() &&
    safeStorageGet(STORAGE_KEYS.dayType) === null &&
    safeStorageGet(STORAGE_KEYS.metaPhase) === null
  );
}

export async function hydrateFromIdbIfEmpty() {
  if (!isLocalStateEmpty()) {
    return false;
  }
  try {
    const db = await openIdb();
    const snap = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!snap || typeof snap !== "object") return false;
    const hasData = Boolean(
      (snap.profile && snap.profile.configured) ||
      (Array.isArray(snap.meals) && snap.meals.length > 0) ||
      (Array.isArray(snap.measures) && snap.measures.length > 0) ||
      (Array.isArray(snap.savedFoods) && snap.savedFoods.length > 0)
    );
    if (!hasData) return false;
    const valid = validateBackupObject({
      app: "plan-alimentaire-seche",
      version: 2,
      exportedAt: snap.lastBackupIso || "",
      data: {
        profile: snap.profile || DEFAULT_PROFILE,
        dayType: snap.dayType || "avg",
        metaPhase: snap.metaPhase || "s1_s3",
        phaseStartedAt: snap.phaseStartedAt || "",
        rotationIdx: Number(snap.rotationIdx || 0),
        meals: Array.isArray(snap.meals) ? snap.meals : [],
        measures: Array.isArray(snap.measures) ? snap.measures : [],
        checkedSteps: snap.checkedSteps || {},
        savedFoods: Array.isArray(snap.savedFoods) ? snap.savedFoods : []
      }
    }, DEFAULT_PROFILE, "avg");
    // Re-check after async IDB read so user actions during startup are never clobbered
    if (!isLocalStateEmpty()) {
      return false;
    }
    safeStorageSet(STORAGE_KEYS.profile, JSON.stringify(valid.profile));
    safeStorageSet(STORAGE_KEYS.dayType, valid.dayType);
    safeStorageSet(STORAGE_KEYS.metaPhase, valid.metaPhase);
    if (valid.phaseStartedAt) safeStorageSet(STORAGE_KEYS.phaseStartedAt, valid.phaseStartedAt);
    else safeStorageRemove(STORAGE_KEYS.phaseStartedAt);
    safeStorageSet(STORAGE_KEYS.rotation, String(valid.rotationIdx));
    safeStorageSet(STORAGE_KEYS.meals, JSON.stringify(valid.meals));
    safeStorageSet(STORAGE_KEYS.measures, JSON.stringify(valid.measures));
    safeStorageSet(STORAGE_KEYS.checkedSteps, JSON.stringify(valid.checkedSteps));
    safeStorageSet(STORAGE_KEYS.savedFoods, JSON.stringify(valid.savedFoods));
    if (snap.lastBackupIso) safeStorageSet(STORAGE_KEYS.lastBackup, snap.lastBackupIso);
    return true;
  } catch (_) {
    return false;
  }
}

export async function clearIdbMirror() {
  try {
    const db = await openIdb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch (_) {
    return false;
  }
}

export async function requestPersistentStorage() {
  try {
    if (typeof navigator !== "undefined" && navigator.storage && typeof navigator.storage.persist === "function") {
      return await navigator.storage.persist();
    }
  } catch (_) {}
  return false;
}

export function buildBackupObject(state) {
  return {
    app: "plan-alimentaire-seche",
    version: 2,
    exportedAt: new Date().toISOString(),
    data: {
      profile: state.profile,
      dayType: state.dayType,
      metaPhase: state.metaPhase,
      phaseStartedAt: state.phaseStartedAt || "",
      rotationIdx: state.rotationIdx,
      meals: state.meals,
      measures: state.measures,
      checkedSteps: state.checkedSteps,
      savedFoods: Array.isArray(state.savedFoods) ? state.savedFoods : []
    }
  };
}

export function validateBackupObject(obj, fallbackProfile = DEFAULT_PROFILE, fallbackDayType = "avg") {
  if (!obj || typeof obj !== "object") throw new Error("Racine JSON invalide.");
  if (obj.app !== "plan-alimentaire-seche") throw new Error("Identifiant d'application non reconnu.");
  if (obj.version !== undefined && obj.version !== 1 && obj.version !== 2) {
    throw new Error("Version de sauvegarde non prise en charge.");
  }
  const d = obj.data;
  if (!d || typeof d !== "object") throw new Error("Bloc 'data' manquant.");
  if (!Array.isArray(d.meals)) throw new Error("'meals' doit être un tableau.");
  if (d.meals.length > MAX_BACKUP_MEALS) {
    throw new Error(`Trop de repas dans la sauvegarde (max ${MAX_BACKUP_MEALS}).`);
  }
  if (!Array.isArray(d.measures)) throw new Error("'measures' doit être un tableau.");
  if (d.measures.length > MAX_BACKUP_MEASURES) {
    throw new Error(`Trop de mesures dans la sauvegarde (max ${MAX_BACKUP_MEASURES}).`);
  }
  if (d.rotationIdx !== undefined && (!Number.isFinite(Number(d.rotationIdx)) || Number(d.rotationIdx) < 0)) {
    throw new Error("'rotationIdx' invalide.");
  }
  const cleanMeals = dedupeEntriesById(d.meals.map((m, idx) => validateMealEntry(m, idx)), "ml");
  const cleanMeasures = dedupeEntriesById(d.measures.map((m, idx) => validateMeasureEntry(m, idx)), "m");
  const cleanSteps = {};
  if (d.checkedSteps && typeof d.checkedSteps === "object" && !Array.isArray(d.checkedSteps)) {
    const stepKeys = Object.keys(d.checkedSteps);
    if (stepKeys.length > MAX_BACKUP_CHECKED_STEPS) {
      throw new Error(`Trop d'étapes cochées dans la sauvegarde (max ${MAX_BACKUP_CHECKED_STEPS}).`);
    }
    stepKeys.forEach(k => {
      if (k.length > MAX_STEP_KEY_LEN) {
        throw new Error(`Clé d'étape cochée trop longue dans la sauvegarde (max ${MAX_STEP_KEY_LEN} caractères).`);
      }
      if (typeof d.checkedSteps[k] === "boolean") cleanSteps[k] = d.checkedSteps[k];
    });
  }
  const nextProfile = d.profile !== undefined ? validateProfile(d.profile, false) : fallbackProfile;
  const nextDayType = (d.dayType === "avg" || d.dayType === "train" || d.dayType === "off") ? d.dayType : fallbackDayType;
  let nextMetaPhase = "s1_s3";
  if (d.metaPhase !== undefined && d.metaPhase !== null) {
    if (typeof d.metaPhase !== "string" || !META_PHASES[d.metaPhase]) {
      throw new Error("'metaPhase' invalide.");
    }
    nextMetaPhase = d.metaPhase;
  }
  let nextPhaseStartedAt = "";
  if (d.phaseStartedAt !== undefined && d.phaseStartedAt !== null && String(d.phaseStartedAt).trim() !== "") {
    const cleanPs = String(d.phaseStartedAt).trim();
    if (!isValidCalendarDate(cleanPs)) {
      throw new Error("'phaseStartedAt' invalide.");
    }
    nextPhaseStartedAt = cleanPs;
  }
  let cleanSavedFoods = [];
  if (Array.isArray(d.savedFoods)) {
    if (d.savedFoods.length > MAX_BACKUP_SAVED_FOODS) {
      throw new Error(`Trop d'aliments enregistrés dans la sauvegarde (max ${MAX_BACKUP_SAVED_FOODS}).`);
    }
    cleanSavedFoods = d.savedFoods.map(item => normalizeSavedFood(item, { strict: true })).filter(Boolean);
  }
  const rawExportedAt = typeof obj.exportedAt === "string" ? obj.exportedAt.trim() : "";
  if (rawExportedAt.length > 64) {
    throw new Error("'exportedAt' trop long dans la sauvegarde.");
  }
  return {
    profile: nextProfile,
    dayType: nextDayType,
    metaPhase: nextMetaPhase,
    phaseStartedAt: nextPhaseStartedAt,
    rotationIdx: Math.floor(Number(d.rotationIdx || 0)),
    meals: cleanMeals,
    measures: cleanMeasures,
    checkedSteps: cleanSteps,
    savedFoods: cleanSavedFoods,
    exportedAt: rawExportedAt || new Date().toISOString()
  };
}

export function shouldRemindBackup(lastBackupIso, thresholdDays = 10, nowMs = Date.now()) {
  if (!lastBackupIso) return { remind: true, daysSince: null };
  const parsed = Date.parse(lastBackupIso);
  if (Number.isNaN(parsed)) return { remind: true, daysSince: null };
  const daysSince = Math.max(0, Math.floor((nowMs - parsed) / 86400000));
  return { remind: daysSince >= thresholdDays, daysSince };
}
