import { getTodayYmd, isValidCalendarDate, dedupeEntriesById } from "./utils.js";
import {
  DEFAULT_PROFILE,
  META_PHASES,
  validateProfile,
  validateMeasureEntry,
  validateMealEntry,
  clampMealName
} from "./calculator.js";
import { normalizeSavedFood } from "./off.js";
import { normalizeBatchSelection } from "./recipes.js";

export const STORAGE_KEYS = {
  profile: "seche_profile",
  dayType: "seche_day_type",
  dayTypeDate: "seche_day_type_date",
  metaPhase: "seche_meta_phase",
  phaseStartedAt: "seche_phase_started_at",
  phaseSuggestDismissed: "seche_phase_suggest_dismissed",
  rotation: "seche_rot",
  meals: "seche_meals",
  measures: "seche_measures",
  checkedSteps: "seche_batch_chk",
  batchSelection: "seche_batch_sel",
  savedFoods: "seche_food_favorites",
  lastBackup: "seche_last_backup",
  theme: "seche_theme",
  demoMode: "seche_demo_mode",
  backupRemindDismissedAt: "seche_backup_remind_dismissed",
  gistToken: "seche_gist_token",
  gistId: "seche_gist_id",
  rejectedEntries: "seche_rejected_entries"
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
  STORAGE_KEYS.batchSelection,
  STORAGE_KEYS.savedFoods,
  STORAGE_KEYS.lastBackup,
  STORAGE_KEYS.theme,
  STORAGE_KEYS.demoMode
]);

const WIPE_STORAGE_KEYS = [
  STORAGE_KEYS.profile,
  STORAGE_KEYS.dayType,
  STORAGE_KEYS.dayTypeDate,
  STORAGE_KEYS.metaPhase,
  STORAGE_KEYS.phaseStartedAt,
  STORAGE_KEYS.phaseSuggestDismissed,
  STORAGE_KEYS.rotation,
  STORAGE_KEYS.meals,
  STORAGE_KEYS.measures,
  STORAGE_KEYS.checkedSteps,
  STORAGE_KEYS.batchSelection,
  STORAGE_KEYS.savedFoods,
  STORAGE_KEYS.lastBackup,
  STORAGE_KEYS.theme,
  STORAGE_KEYS.demoMode,
  STORAGE_KEYS.backupRemindDismissedAt,
  STORAGE_KEYS.gistToken,
  STORAGE_KEYS.gistId,
  STORAGE_KEYS.rejectedEntries
];

const IDB_NAME = "suivi_poids_db";
const IDB_STORE = "kv";
const IDB_KEY = "snapshot_v1";
const IDB_BEFORE_RESET_KEY = "snapshot_before_reset";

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

export const QUARANTINE_PREFIX = "seche_quarantine_";

const QUARANTINE_PROTECTED_KEYS = new Set([
  STORAGE_KEYS.profile,
  STORAGE_KEYS.meals,
  STORAGE_KEYS.measures,
  STORAGE_KEYS.checkedSteps,
  STORAGE_KEYS.savedFoods
]);

const quarantinedEntries = new Map();

function findExistingQuarantineBackupKey(key, raw) {
  try {
    if (typeof localStorage === "undefined") return null;
    const prefix = `${QUARANTINE_PREFIX}${key}_`;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix) && localStorage.getItem(k) === raw) {
        return k;
      }
    }
  } catch (_) {}
  return null;
}

export function quarantineCorruptKey(key, raw) {
  if (!QUARANTINE_PROTECTED_KEYS.has(key)) return null;
  const existing = quarantinedEntries.get(key);
  if (existing && existing.raw === raw) {
    return existing;
  }
  const reusedKey = findExistingQuarantineBackupKey(key, raw);
  const backupKey = reusedKey || `${QUARANTINE_PREFIX}${key}_${Date.now()}`;
  const storedInLocal = reusedKey ? true : safeStorageSet(backupKey, raw);
  const entry = {
    key,
    raw,
    backupKey: storedInLocal ? backupKey : null,
    detectedAt: new Date().toISOString(),
    storedInLocal
  };
  quarantinedEntries.set(key, entry);
  return entry;
}

export function isKeyQuarantined(key) {
  return quarantinedEntries.has(key);
}

export function hasQuarantinedKeys() {
  return quarantinedEntries.size > 0;
}

export function getQuarantinedEntries() {
  return Array.from(quarantinedEntries.values()).map(entry => ({ ...entry }));
}

export function resetQuarantineState() {
  quarantinedEntries.clear();
}

export function clearAllQuarantineStorageKeys() {
  try {
    if (typeof localStorage === "undefined") return;
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(QUARANTINE_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach(safeStorageRemove);
  } catch (_) {}
}

export function clearQuarantinedKeys(options = {}) {
  const { removeCorruptValues = false } = options;
  const entries = getQuarantinedEntries();
  entries.forEach(entry => {
    if (entry.backupKey) safeStorageRemove(entry.backupKey);
    if (removeCorruptValues) safeStorageRemove(entry.key);
  });
  clearAllQuarantineStorageKeys();
  quarantinedEntries.clear();
  return entries.map(e => e.key);
}

export function buildQuarantineExportObject() {
  return {
    app: "plan-alimentaire-seche-quarantine",
    version: 1,
    exportedAt: new Date().toISOString(),
    entries: getQuarantinedEntries()
      .filter(entry => QUARANTINE_PROTECTED_KEYS.has(entry.key))
      .map(entry => ({
        key: entry.key,
        detectedAt: entry.detectedAt,
        backupKey: entry.backupKey,
        raw: entry.raw
      }))
  };
}

export function safeStorageGet(key) {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

export function safeStorageGetJson(key, fallback, options = {}) {
  const raw = safeStorageGet(key);
  if (raw === null) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch (_) {
    if (options.quarantine !== false && QUARANTINE_PROTECTED_KEYS.has(key)) {
      quarantineCorruptKey(key, raw);
    }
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
  // Training / Off is a choice for one day: it falls back to the average the next day.
  const isToday = safeStorageGet(STORAGE_KEYS.dayTypeDate) === getTodayYmd();
  return isToday && (dt === "train" || dt === "off") ? dt : "avg";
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

const withClampedName = (m) => (m && typeof m.name === "string") ? { ...m, name: clampMealName(m.name) } : m;

export function getRejectedEntries() {
  const saved = safeStorageGetJson(STORAGE_KEYS.rejectedEntries, []);
  return Array.isArray(saved) ? saved : [];
}

// Entries refused on load vanish from their list at the next save: keep the raw value aside first.
function keepRejectedEntries(list, entries) {
  if (!entries.length) return;
  const kept = getRejectedEntries();
  const known = new Set(kept.map(r => JSON.stringify(r)));
  const fresh = entries.map(entry => ({ list, entry })).filter(r => !known.has(JSON.stringify(r)));
  if (fresh.length) safeStorageSet(STORAGE_KEYS.rejectedEntries, JSON.stringify([...kept, ...fresh]));
}

function loadValidEntries(key, list, idPrefix, validate) {
  const saved = safeStorageGetJson(key, []);
  if (!Array.isArray(saved)) return [];
  const out = [];
  const rejected = [];
  saved.forEach((m, idx) => {
    try { out.push(validate(m, idx)); } catch (_) { rejected.push(m); }
  });
  keepRejectedEntries(list, rejected);
  return dedupeEntriesById(out, idPrefix);
}

export function loadInitialMeals() {
  return loadValidEntries(STORAGE_KEYS.meals, "meals", "ml", (m, idx) => validateMealEntry(withClampedName(m), idx));
}

export function loadInitialMeasures() {
  return loadValidEntries(STORAGE_KEYS.measures, "measures", "m", validateMeasureEntry);
}

export function loadInitialSteps() {
  const saved = safeStorageGetJson(STORAGE_KEYS.checkedSteps, {});
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  const clean = {};
  Object.keys(saved).forEach(k => { if (typeof saved[k] === "boolean") clean[k] = saved[k]; });
  return clean;
}

export function loadInitialBatchSelection() {
  return normalizeBatchSelection(safeStorageGetJson(STORAGE_KEYS.batchSelection, null));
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
  "batchSelection",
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
  profile: (state, writeOrSkip) => {
    writeOrSkip(STORAGE_KEYS.profile, JSON.stringify(state.profile));
  },
  dayType: (state, writeOrSkip) => {
    safeStorageSet(STORAGE_KEYS.dayTypeDate, getTodayYmd());
    writeOrSkip(STORAGE_KEYS.dayType, state.dayType);
  },
  metaPhase: (state, writeOrSkip) => {
    writeOrSkip(STORAGE_KEYS.metaPhase, state.metaPhase);
  },
  phaseStartedAt: (state, writeOrSkip) => {
    if (state.phaseStartedAt && isValidCalendarDate(state.phaseStartedAt)) {
      writeOrSkip(STORAGE_KEYS.phaseStartedAt, state.phaseStartedAt);
    } else if (!isKeyQuarantined(STORAGE_KEYS.phaseStartedAt)) {
      safeStorageRemove(STORAGE_KEYS.phaseStartedAt);
    }
  },
  rotation: (state, writeOrSkip) => {
    writeOrSkip(STORAGE_KEYS.rotation, String(state.rotationIdx));
  },
  meals: (state, writeOrSkip) => {
    writeOrSkip(STORAGE_KEYS.meals, JSON.stringify(state.meals));
  },
  measures: (state, writeOrSkip) => {
    writeOrSkip(STORAGE_KEYS.measures, JSON.stringify(state.measures));
  },
  checkedSteps: (state, writeOrSkip) => {
    writeOrSkip(STORAGE_KEYS.checkedSteps, JSON.stringify(state.checkedSteps));
  },
  batchSelection: (state, writeOrSkip) => {
    if (state.batchSelection) {
      writeOrSkip(STORAGE_KEYS.batchSelection, JSON.stringify(state.batchSelection));
    } else {
      safeStorageRemove(STORAGE_KEYS.batchSelection);
    }
  },
  savedFoods: (state, writeOrSkip) => {
    writeOrSkip(STORAGE_KEYS.savedFoods, JSON.stringify(state.savedFoods || []));
  },
  demoMode: (state, writeOrSkip) => {
    if (state.isDemoMode) {
      writeOrSkip(STORAGE_KEYS.demoMode, "1");
    } else {
      safeStorageRemove(STORAGE_KEYS.demoMode);
    }
  },
  lastBackup: (state, writeOrSkip) => {
    if (state.lastBackupIso) {
      writeOrSkip(STORAGE_KEYS.lastBackup, state.lastBackupIso);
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
let pendingIdbPromise = null;
let pendingIdbResolve = null;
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
    batchSelection: state.batchSelection || null,
    savedFoods: state.savedFoods || [],
    lastBackupIso: state.lastBackupIso || ""
  };
}

function scheduleIdbSync(snapshot, delayMs = IDB_SYNC_DEBOUNCE_MS) {
  pendingIdbSnapshot = snapshot;
  if (!pendingIdbPromise) {
    pendingIdbPromise = new Promise((resolve) => {
      pendingIdbResolve = resolve;
    });
  }
  if (idbSyncTimer !== null) {
    clearTimeout(idbSyncTimer);
  }
  idbSyncTimer = setTimeout(() => {
    idbSyncTimer = null;
    flushPendingIdbSync();
  }, delayMs);
  return pendingIdbPromise;
}

export function cancelPendingIdbSync() {
  idbSyncGeneration++;
  if (idbSyncTimer !== null) {
    clearTimeout(idbSyncTimer);
    idbSyncTimer = null;
  }
  pendingIdbSnapshot = null;
  if (pendingIdbResolve) {
    const res = pendingIdbResolve;
    pendingIdbResolve = null;
    pendingIdbPromise = null;
    res(null);
  }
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
  const res = pendingIdbResolve;
  pendingIdbSnapshot = null;
  pendingIdbResolve = null;
  pendingIdbPromise = null;
  const gen = idbSyncGeneration;
  const p = syncStateToIdb(snapshot, gen);
  if (res) p.then(res, () => res(false));
  return p;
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
  const failedKeys = [];
  const skippedQuarantinedKeys = [];
  if (uniqueKeys.size === 0) {
    return {
      ok: true,
      localStorageOk: true,
      failedKeys,
      skippedQuarantinedKeys,
      idbStatus: "skipped",
      idbPromise: Promise.resolve(null)
    };
  }
  const writeOrSkip = (key, value) => {
    if (isKeyQuarantined(key)) {
      skippedQuarantinedKeys.push(key);
      return;
    }
    if (!safeStorageSet(key, value)) {
      failedKeys.push(key);
    }
  };
  for (const key of uniqueKeys) {
    STATE_KEY_WRITERS[key](state, writeOrSkip);
  }

  // Never store tokens or passphrases in IndexedDB backup mirror,
  // and pause IDB mirror updates while quarantined keys await recovery.
  let idbStatus = "skipped";
  let idbPromise = Promise.resolve(null);
  if (!state.isDemoMode) {
    if (hasQuarantinedKeys()) {
      cancelPendingIdbSync();
      idbStatus = "paused";
      idbPromise = Promise.resolve(null);
    } else if (typeof indexedDB === "undefined") {
      idbStatus = "pending";
      idbPromise = Promise.resolve(false);
    } else {
      idbStatus = "pending";
      idbPromise = scheduleIdbSync(buildIdbSnapshot(state));
    }
  }
  const localStorageOk = failedKeys.length === 0;
  return {
    ok: localStorageOk,
    localStorageOk,
    failedKeys,
    skippedQuarantinedKeys,
    idbStatus,
    idbPromise
  };
}

export function persistAllState(state) {
  return persistStateKeys(state, ALL_PERSISTED_STATE_KEYS);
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
  if (hasQuarantinedKeys()) return false;
  if (safeStorageGet(STORAGE_KEYS.dayType) !== null) return false;
  if (safeStorageGet(STORAGE_KEYS.metaPhase) !== null) return false;
  if (loadDemoModeFlag()) return false;
  if (loadInitialProfile().configured) return false;
  if (loadInitialMeals().length > 0) return false;
  if (loadInitialMeasures().length > 0) return false;
  if (loadInitialSavedFoods().length > 0) return false;
  return true;
}

async function readValidatedIdbSnapshot(key = IDB_KEY) {
  const db = await openIdb();
  const snap = await new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readonly");
    const req = tx.objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
  if (!snap || typeof snap !== "object") return null;
  const hasData = Boolean(
    (snap.profile && snap.profile.configured) ||
    (Array.isArray(snap.meals) && snap.meals.length > 0) ||
    (Array.isArray(snap.measures) && snap.measures.length > 0) ||
    (Array.isArray(snap.savedFoods) && snap.savedFoods.length > 0)
  );
  if (!hasData) return null;
  const backup = {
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
      batchSelection: snap.batchSelection || null,
      savedFoods: Array.isArray(snap.savedFoods) ? snap.savedFoods : []
    }
  };
  return { snap, backup, valid: validateBackupObject(backup, DEFAULT_PROFILE, "avg") };
}

// "mirror": current safety copy. "beforeReset": the one set aside by archiveIdbMirror().
export async function readSafetyCopy(which = "mirror") {
  try {
    const res = await readValidatedIdbSnapshot(which === "beforeReset" ? IDB_BEFORE_RESET_KEY : IDB_KEY);
    return res ? res.backup : null;
  } catch (_) {
    return null;
  }
}

export async function archiveIdbMirror() {
  try {
    const db = await openIdb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => { if (req.result) store.put(req.result, IDB_BEFORE_RESET_KEY); };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB write error"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
    return true;
  } catch (_) {
    return false;
  }
}

function writeValidatedSnapshotToLocal(valid, lastBackupIso) {
  const failedKeys = [];
  const trySet = (key, value) => {
    if (!safeStorageSet(key, value)) failedKeys.push(key);
  };
  trySet(STORAGE_KEYS.profile, JSON.stringify(valid.profile));
  trySet(STORAGE_KEYS.dayType, valid.dayType);
  trySet(STORAGE_KEYS.metaPhase, valid.metaPhase);
  if (valid.phaseStartedAt) trySet(STORAGE_KEYS.phaseStartedAt, valid.phaseStartedAt);
  else safeStorageRemove(STORAGE_KEYS.phaseStartedAt);
  trySet(STORAGE_KEYS.rotation, String(valid.rotationIdx));
  trySet(STORAGE_KEYS.meals, JSON.stringify(valid.meals));
  trySet(STORAGE_KEYS.measures, JSON.stringify(valid.measures));
  trySet(STORAGE_KEYS.checkedSteps, JSON.stringify(valid.checkedSteps));
  if (valid.batchSelection) trySet(STORAGE_KEYS.batchSelection, JSON.stringify(valid.batchSelection));
  else safeStorageRemove(STORAGE_KEYS.batchSelection);
  trySet(STORAGE_KEYS.savedFoods, JSON.stringify(valid.savedFoods));
  if (lastBackupIso) trySet(STORAGE_KEYS.lastBackup, lastBackupIso);
  else safeStorageRemove(STORAGE_KEYS.lastBackup);
  return failedKeys;
}

export async function hydrateFromIdbIfEmpty() {
  if (hasQuarantinedKeys() || !isLocalStateEmpty()) {
    return false;
  }
  let db = null;
  try {
    const res = await readValidatedIdbSnapshot();
    if (!res) return false;
    // Re-check after async IDB read so user actions or quarantine during startup are never clobbered
    if (hasQuarantinedKeys() || !isLocalStateEmpty()) {
      return false;
    }
    writeValidatedSnapshotToLocal(res.valid, res.snap.lastBackupIso);
    return true;
  } catch (_) {
    clearCachedIdb(db);
    return false;
  }
}

export async function restoreFromIdbMirror() {
  try {
    const res = await readValidatedIdbSnapshot();
    if (!res) return { ok: false, reason: "empty", failedKeys: [] };
    clearQuarantinedKeys({ removeCorruptValues: false });
    const failedKeys = writeValidatedSnapshotToLocal(res.valid, res.snap.lastBackupIso);
    return {
      ok: true,
      writeOk: failedKeys.length === 0,
      failedKeys,
      restored: res.valid
    };
  } catch (_) {
    return { ok: false, reason: "error", failedKeys: [] };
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
        tx.objectStore(IDB_STORE).delete(IDB_BEFORE_RESET_KEY);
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
      batchSelection: state.batchSelection || null,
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
  const cleanMeals = dedupeEntriesById(d.meals.map((m, idx) => validateMealEntry(withClampedName(m), idx)), "ml");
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
    batchSelection: normalizeBatchSelection(d.batchSelection),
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
