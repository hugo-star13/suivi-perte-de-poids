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

export const IDB_SYNC_DEBOUNCE_MS = 500;

const ALL_PERSISTED_STATE_KEYS = [
  "profile",
  "dayType",
  "metaPhase",
  "phaseStartedAt",
  "rotation",
  "meals",
  "measures",
  "checkedSteps",
  "savedFoods",
  "demoMode",
  "lastBackup"
];

const STATE_KEY_ALIASES = {
  rotationIdx: "rotation",
  isDemoMode: "demoMode",
  lastBackupIso: "lastBackup"
};

const STATE_KEY_WRITERS = {
  profile: (state) => {
    safeStorageSet(STORAGE_KEYS.profile, JSON.stringify(state.profile));
  },
  dayType: (state) => {
    safeStorageSet(STORAGE_KEYS.dayType, state.dayType);
  },
  metaPhase: (state) => {
    safeStorageSet(STORAGE_KEYS.metaPhase, state.metaPhase);
  },
  phaseStartedAt: (state) => {
    if (state.phaseStartedAt && isValidCalendarDate(state.phaseStartedAt)) {
      safeStorageSet(STORAGE_KEYS.phaseStartedAt, state.phaseStartedAt);
    } else {
      safeStorageRemove(STORAGE_KEYS.phaseStartedAt);
    }
  },
  rotation: (state) => {
    safeStorageSet(STORAGE_KEYS.rotation, String(state.rotationIdx));
  },
  meals: (state) => {
    safeStorageSet(STORAGE_KEYS.meals, JSON.stringify(state.meals));
  },
  measures: (state) => {
    safeStorageSet(STORAGE_KEYS.measures, JSON.stringify(state.measures));
  },
  checkedSteps: (state) => {
    safeStorageSet(STORAGE_KEYS.checkedSteps, JSON.stringify(state.checkedSteps));
  },
  savedFoods: (state) => {
    safeStorageSet(STORAGE_KEYS.savedFoods, JSON.stringify(state.savedFoods || []));
  },
  demoMode: (state) => {
    if (state.isDemoMode) {
      safeStorageSet(STORAGE_KEYS.demoMode, "1");
    } else {
      safeStorageRemove(STORAGE_KEYS.demoMode);
    }
  },
  lastBackup: (state) => {
    if (state.lastBackupIso) {
      safeStorageSet(STORAGE_KEYS.lastBackup, state.lastBackupIso);
    } else {
      safeStorageRemove(STORAGE_KEYS.lastBackup);
    }
  }
};

let cachedIdb = null;
let cachedIdbPromise = null;
let cachedIdbFactory = null;
let idbSyncTimer = null;
let pendingIdbSnapshot = null;
let idbSyncGeneration = 0;

function clearCachedIdb(dbToClose = null) {
  const target = dbToClose || cachedIdb;
  if (!dbToClose || cachedIdb === dbToClose) {
    cachedIdb = null;
    cachedIdbPromise = null;
    cachedIdbFactory = null;
  }
  if (target && typeof target.close === "function") {
    try {
      target.close();
    } catch (_) {}
  }
}

function buildIdbSnapshot(state) {
  // Never store tokens or passphrases in IndexedDB backup mirror
  return {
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
  };
}

function scheduleIdbSync(snapshot, delayMs = IDB_SYNC_DEBOUNCE_MS) {
  pendingIdbSnapshot = snapshot;
  if (idbSyncTimer !== null) {
    clearTimeout(idbSyncTimer);
  }
  idbSyncTimer = setTimeout(() => {
    idbSyncTimer = null;
    flushPendingIdbSync();
  }, delayMs);
}

export function cancelPendingIdbSync() {
  idbSyncGeneration++;
  if (idbSyncTimer !== null) {
    clearTimeout(idbSyncTimer);
    idbSyncTimer = null;
  }
  pendingIdbSnapshot = null;
}

export function flushPendingIdbSync() {
  if (idbSyncTimer !== null) {
    clearTimeout(idbSyncTimer);
    idbSyncTimer = null;
  }
  if (!pendingIdbSnapshot) {
    return Promise.resolve(false);
  }
  const snapshot = pendingIdbSnapshot;
  pendingIdbSnapshot = null;
  const gen = idbSyncGeneration;
  return syncStateToIdb(snapshot, gen);
}

export function persistStateKeys(state, keys) {
  const requested = (keys === undefined || keys === null)
    ? ALL_PERSISTED_STATE_KEYS
    : keys;
  const uniqueKeys = new Set();
  for (const rawKey of requested) {
    const canonical = STATE_KEY_ALIASES[rawKey] || rawKey;
    if (Object.prototype.hasOwnProperty.call(STATE_KEY_WRITERS, canonical)) {
      uniqueKeys.add(canonical);
    }
  }
  if (uniqueKeys.size === 0) {
    return;
  }
  for (const key of uniqueKeys) {
    STATE_KEY_WRITERS[key](state);
  }
  // Never store tokens or passphrases in IndexedDB backup mirror
  if (!state.isDemoMode) {
    scheduleIdbSync(buildIdbSnapshot(state));
  }
}

export function persistAllState(state) {
  persistStateKeys(state, ALL_PERSISTED_STATE_KEYS);
}

function openIdb() {
  if (typeof indexedDB === "undefined") {
    clearCachedIdb();
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (cachedIdbFactory && cachedIdbFactory !== indexedDB) {
    cachedIdb = null;
    cachedIdbPromise = null;
    cachedIdbFactory = null;
  }
  if (cachedIdb) {
    return Promise.resolve(cachedIdb);
  }
  if (cachedIdbPromise) {
    return cachedIdbPromise;
  }
  const factory = indexedDB;
  cachedIdbFactory = factory;
  cachedIdbPromise = new Promise((resolve, reject) => {
    let req;
    try {
      req = factory.open(IDB_NAME, 1);
    } catch (err) {
      cachedIdbPromise = null;
      cachedIdbFactory = null;
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      cachedIdb = db;
      cachedIdbPromise = null;
      db.onclose = () => {
        if (cachedIdb === db) {
          cachedIdb = null;
          cachedIdbPromise = null;
          cachedIdbFactory = null;
        }
      };
      db.onversionchange = () => {
        clearCachedIdb(db);
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedIdbPromise = null;
      cachedIdbFactory = null;
      reject(req.error || new Error("IndexedDB open error"));
    };
  });
  return cachedIdbPromise;
}

export async function syncStateToIdb(snapshot, expectedGeneration = null) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const hadCached = Boolean(cachedIdb);
    let db = null;
    try {
      db = await openIdb();
      if (expectedGeneration !== null && expectedGeneration !== idbSyncGeneration) {
        return false;
      }
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(snapshot, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("IndexedDB write error"));
        tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
      });
      return true;
    } catch (_) {
      clearCachedIdb(db);
      if (!hadCached || attempt === 1) {
        return false;
      }
    }
  }
  return false;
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
  let db = null;
  try {
    db = await openIdb();
    const snap = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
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
    clearCachedIdb(db);
    return false;
  }
}

export async function clearIdbMirror() {
  cancelPendingIdbSync();
  for (let attempt = 0; attempt < 2; attempt++) {
    const hadCached = Boolean(cachedIdb);
    let db = null;
    try {
      db = await openIdb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).delete(IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("IndexedDB delete error"));
        tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
      });
      return true;
    } catch (_) {
      clearCachedIdb(db);
      if (!hadCached || attempt === 1) {
        return false;
      }
    }
  }
  return false;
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
  if (!Array.isArray(d.measures)) throw new Error("'measures' doit être un tableau.");
  if (d.rotationIdx !== undefined && (!Number.isFinite(Number(d.rotationIdx)) || Number(d.rotationIdx) < 0)) {
    throw new Error("'rotationIdx' invalide.");
  }
  const cleanMeals = dedupeEntriesById(d.meals.map((m, idx) => validateMealEntry(m, idx)), "ml");
  const cleanMeasures = dedupeEntriesById(d.measures.map((m, idx) => validateMeasureEntry(m, idx)), "m");
  const cleanSteps = {};
  if (d.checkedSteps && typeof d.checkedSteps === "object" && !Array.isArray(d.checkedSteps)) {
    Object.keys(d.checkedSteps).forEach(k => {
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
  const cleanSavedFoods = Array.isArray(d.savedFoods)
    ? d.savedFoods.map(normalizeSavedFood).filter(Boolean)
    : [];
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
    exportedAt: typeof obj.exportedAt === "string" && obj.exportedAt.trim() ? obj.exportedAt : new Date().toISOString()
  };
}

export function shouldRemindBackup(lastBackupIso, thresholdDays = 10, nowMs = Date.now()) {
  if (!lastBackupIso) return { remind: true, daysSince: null };
  const parsed = Date.parse(lastBackupIso);
  if (Number.isNaN(parsed)) return { remind: true, daysSince: null };
  const daysSince = Math.max(0, Math.floor((nowMs - parsed) / 86400000));
  return { remind: daysSince >= thresholdDays, daysSince };
}
