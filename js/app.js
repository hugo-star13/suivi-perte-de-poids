import {
  round50,
  formatInt,
  formatDec,
  formatQtyNumber,
  formatQty,
  formatMacrosBadge,
  getTodayYmd,
  addDaysYmd,
  isValidCalendarDate,
  formatBackupDate,
  escapeHtml,
  parseNullableNumber
} from "./utils.js";
import {
  DEFAULT_PROFILE,
  MEAL_SLOTS,
  MEAL_SLOT_ORDER,
  normalizeMealSlot,
  META_PHASES,
  META_PHASE_ORDER,
  getActivePhase,
  validateProfile,
  validateMeasureEntry,
  updateMealEntry,
  updateMeasureEntry,
  clampMealName,
  cloneMealEntry,
  cloneMealsForDate,
  getMeasureLeanKg,
  getProfileLeanKg,
  getProfileMusclePct,
  computeWeightTrendSummary,
  evaluatePhaseTimeline,
  computeTargets,
  getTargetForDate,
  isWeighInDue
} from "./calculator.js";
import {
  mainBatches,
  breakfastRotations,
  snackRotations,
  STARCH_KEYWORDS,
  BATCH_SLOTS,
  getActiveMenuRotation,
  getBatchDishes,
  estimateBatchMinutes,
  getPhaseAdjustedQty,
  getScaledRecipeMacros,
  summarizeIngredients,
  aggregateIngredients,
  dishHasTuna,
  getIngredientCookInfo
} from "./recipes.js";
import {
  computeFoodMacros,
  foodIdentityKey,
  upsertSavedFood,
  toggleFavoriteFood,
  removeSavedFood,
  searchOpenFoodFacts
} from "./off.js";
import {
  STORAGE_KEYS,
  SYNC_STORAGE_KEYS,
  getAllWipeKeys,
  safeStorageGet,
  safeStorageGetJson,
  safeStorageSet,
  safeStorageRemove,
  loadInitialProfile,
  loadInitialDayType,
  loadInitialMetaPhase,
  loadInitialPhaseStartedAt,
  loadInitialRotationIdx,
  loadInitialMeals,
  loadInitialMeasures,
  loadInitialSteps,
  loadInitialBatchSelection,
  loadInitialSavedFoods,
  loadLastBackupIso,
  loadDemoModeFlag,
  persistAllState,
  persistStateKeys,
  flushPendingIdbSync,
  hydrateFromIdbIfEmpty,
  restoreFromIdbMirror,
  readSafetyCopy,
  archiveIdbMirror,
  getRejectedEntries,
  clearIdbMirror,
  requestPersistentStorage,
  buildBackupObject,
  validateBackupObject,
  shouldRemindBackup,
  MAX_BACKUP_BYTES,
  getUtf8ByteLength,
  hasQuarantinedKeys,
  getQuarantinedEntries,
  buildQuarantineExportObject,
  clearQuarantinedKeys,
  clearAllQuarantineStorageKeys,
  resetQuarantineState
} from "./storage.js";
import {
  CHART_METRICS,
  renderWeightChart,
  renderCalorieReport as renderCalorieReportView
} from "./charts.js";
import { createBarcodeScannerController } from "./scanner.js";
import { pushEncryptedGist, pullEncryptedGist } from "./sync.js";
import { createDemoSnapshot } from "./demo.js";

// ---------------------------------------------------------------------------
// App State
// ---------------------------------------------------------------------------
let profile = { ...DEFAULT_PROFILE };
let dayType = "avg";
let metaPhase = "s1_s3";
let phaseStartedAt = "";
let rotationIdx = 0;
let meals = [];
let measures = [];
let checkedSteps = {};
let batchSelection = null; // validated slot ids, null until the user picks dishes for this rotation
let savedFoods = [];
let lastBackupIso = "";
let isDemoMode = false;

const ALL_TABS = ["dash", "meta", "menu", "batch", "log", "measures", "backup"];
let activeTab = "dash";
const dirtyTabs = new Set(ALL_TABS);

function markTabsDirty(...tabs) {
  const list = tabs.length ? tabs : ALL_TABS;
  list.forEach(t => dirtyTabs.add(t));
}

function markAllTabsDirty() {
  ALL_TABS.forEach(t => dirtyTabs.add(t));
}

const selectedMetrics = new Set(["weight"]);
let weightChartRange = "all";
let calReportRange = "7d";
let batchDetailsExpanded = false;
let batchDraft = null; // Set of slot ids while the dish picker is open
const foodSearchCache = new Map();
let lastFoodResults = [];
let foodSearchInFlight = false;
let lastFocusedBeforeModal = null;
let backupReminderSnoozed = false;
let userInteractedOnStartup = false;
let profileFormDirty = false;
let lastKnownTodayYmd = getTodayYmd();
let storageSyncTimer = null;
let editingMealId = null;
let editingMeasureId = null;

function getStateSnapshot() {
  return {
    profile,
    dayType,
    metaPhase,
    phaseStartedAt,
    rotationIdx,
    meals,
    measures,
    checkedSteps,
    batchSelection,
    savedFoods,
    lastBackupIso,
    isDemoMode
  };
}

let persistSeq = 0;
const storageHealth = {
  localFailed: false,
  failedKeys: [],
  idbFailed: false
};

const STORAGE_KEY_LABELS = {
  [STORAGE_KEYS.profile]: "Profil",
  [STORAGE_KEYS.meals]: "Journal des repas",
  [STORAGE_KEYS.measures]: "Mesures et pesées",
  [STORAGE_KEYS.checkedSteps]: "Checklist batch",
  [STORAGE_KEYS.batchSelection]: "Plats du batch",
  [STORAGE_KEYS.savedFoods]: "Aliments favoris"
};

function formatStorageKeyLabels(keys) {
  return Array.from(new Set(keys.map(k => STORAGE_KEY_LABELS[k] || k))).join(", ");
}

function setBatchSelection(selection) {
  batchSelection = selection;
  batchDraft = null;
}

function scrollAppToTop() {
  if (typeof window !== "undefined") {
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const mainEl = typeof document !== "undefined" ? document.querySelector("main") : null;
  if (mainEl && typeof mainEl.scrollTo === "function") {
    mainEl.scrollTo({ top: 0, behavior: "instant" });
  }
}

function renderStorageHealthBanners() {
  const errBanner = document.getElementById("storageErrorBanner");
  const errTxt = document.getElementById("storageErrorTxt");
  if (errBanner && errTxt) {
    const wasHidden = errBanner.classList.contains("hidden");
    const hasErr = storageHealth.localFailed || storageHealth.idbFailed;
    errBanner.classList.toggle("hidden", !hasErr);
    if (storageHealth.localFailed && storageHealth.idbFailed) {
      errTxt.innerHTML = "<strong>Enregistrement local et miroir interne impossibles :</strong> le stockage du navigateur est plein ou restreint. Vos modifications récentes ne sont conservées qu'en mémoire. Exportez une sauvegarde JSON avant de fermer cet onglet.";
    } else if (storageHealth.localFailed) {
      errTxt.innerHTML = "<strong>Enregistrement local impossible :</strong> le stockage du navigateur est plein ou restreint. Vos modifications récentes ne sont conservées qu'en mémoire. Exportez une sauvegarde JSON avant de fermer cet onglet.";
    } else if (storageHealth.idbFailed) {
      errTxt.innerHTML = "<strong>Miroir local indisponible :</strong> la copie de secours interne n'a pas pu être mise à jour. Exportez une sauvegarde JSON par précaution.";
    }
    if (wasHidden && hasErr && typeof window !== "undefined") {
      scrollAppToTop();
    }
  }

  const qBanner = document.getElementById("quarantineRecoveryBanner");
  const qTxt = document.getElementById("quarantineRecoveryTxt");
  if (qBanner && qTxt) {
    const wasHidden = qBanner.classList.contains("hidden");
    const entries = getQuarantinedEntries();
    qBanner.classList.toggle("hidden", entries.length === 0);
    if (entries.length > 0) {
      const names = escapeHtml(formatStorageKeyLabels(entries.map(e => e.key)));
      const storageNote = entries.some(e => !e.storedInLocal)
        ? " Les données brutes sont conservées en mémoire car le stockage est plein."
        : " Une copie brute a été mise en quarantaine.";
      qTxt.innerHTML = `<strong>Données locales endommagées (${names}) :</strong> la sauvegarde automatique est mise en pause sur ces éléments pour éviter toute perte.${storageNote} Choisissez une action de récupération ci-dessous.`;
      if (wasHidden && typeof window !== "undefined") {
        scrollAppToTop();
      }
    }
  }
}

function persistState(keys) {
  const seq = ++persistSeq;
  const health = (keys === undefined || keys === null)
    ? persistAllState(getStateSnapshot())
    : persistStateKeys(getStateSnapshot(), keys);
  storageHealth.localFailed = !health.localStorageOk;
  storageHealth.failedKeys = health.failedKeys;
  renderStorageHealthBanners();
  if (health.idbStatus === "pending" && health.idbPromise) {
    health.idbPromise.then((idbOk) => {
      if (seq !== persistSeq) return;
      storageHealth.idbFailed = idbOk === false;
      renderStorageHealthBanners();
    });
  } else if (health.idbStatus === "skipped") {
    storageHealth.idbFailed = false;
    renderStorageHealthBanners();
  }
  return health;
}

// ---------------------------------------------------------------------------
// Toast & Clipboard
// ---------------------------------------------------------------------------
let toastTimer = null;
let toastCleanupTimer = null;
let activeToastAction = null;

function hideToast() {
  const el = document.getElementById("toast");
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (toastCleanupTimer) {
    clearTimeout(toastCleanupTimer);
    toastCleanupTimer = null;
  }
  activeToastAction = null;
  if (!el) return;
  el.classList.remove("show", "has-action");
  const btn = el.querySelector(".toast-action");
  if (btn) btn.disabled = true;
  toastCleanupTimer = setTimeout(() => {
    toastCleanupTimer = null;
    if (!el.classList.contains("show")) {
      el.textContent = "";
    }
  }, 220);
}

function toast(msg, options = {}) {
  const el = document.getElementById("toast");
  if (!el) return;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (toastCleanupTimer) {
    clearTimeout(toastCleanupTimer);
    toastCleanupTimer = null;
  }
  activeToastAction = null;
  el.textContent = "";
  const msgSpan = document.createElement("span");
  msgSpan.className = "toast-msg";
  msgSpan.textContent = msg;
  el.appendChild(msgSpan);

  const hasAction = Boolean(options && options.actionLabel && typeof options.onAction === "function");
  if (hasAction) {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "toast-action";
    actionBtn.textContent = options.actionLabel;
    const onAction = options.onAction;
    activeToastAction = onAction;
    actionBtn.addEventListener("click", () => {
      if (activeToastAction !== onAction) return;
      hideToast();
      onAction();
    });
    actionBtn.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        hideToast();
      }
    });
    el.appendChild(actionBtn);
    el.classList.add("has-action");
  } else {
    el.classList.remove("has-action");
  }

  el.classList.add("show");
  const duration = typeof options.durationMs === "number"
    ? options.durationMs
    : (hasAction ? 5000 : 2200);
  toastTimer = setTimeout(hideToast, duration);
}

async function copyText(text, okMsg) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      toast(okMsg);
      return true;
    }
  } catch (_) {}
  const tmp = document.createElement("textarea");
  tmp.value = text;
  tmp.setAttribute("readonly", "");
  tmp.style.position = "fixed";
  tmp.style.opacity = "0";
  document.body.appendChild(tmp);
  let ok = false;
  try {
    tmp.focus();
    tmp.select();
    try { tmp.setSelectionRange(0, text.length); } catch (_) {}
    ok = Boolean(document.execCommand("copy"));
  } catch (_) {
    ok = false;
  } finally {
    tmp.remove();
  }
  toast(ok ? okMsg : "Copie impossible sur ce navigateur");
  return ok;
}

// ---------------------------------------------------------------------------
// Theme (system default + live OS change + manual override)
// ---------------------------------------------------------------------------
function getSystemTheme() {
  return (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
}

function getSavedOrSystemTheme() {
  const saved = safeStorageGet(STORAGE_KEYS.theme);
  if (saved === "dark" || saved === "light") return saved;
  return getSystemTheme();
}

function applyTheme(theme) {
  const resolved = (theme === "dark" || theme === "light") ? theme : getSystemTheme();
  document.documentElement.dataset.theme = resolved;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute("content", resolved === "dark" ? "#161b22" : "#0f766e");
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  safeStorageSet(STORAGE_KEYS.theme, next);
}

if (window.matchMedia) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystemThemeChange = () => {
    const saved = safeStorageGet(STORAGE_KEYS.theme);
    if (saved !== "dark" && saved !== "light") {
      applyTheme(getSystemTheme());
    }
  };
  if (typeof mq.addEventListener === "function") mq.addEventListener("change", onSystemThemeChange);
  else if (typeof mq.addListener === "function") mq.addListener(onSystemThemeChange);
}

document.getElementById("themeToggleDesk").addEventListener("click", toggleTheme);
document.getElementById("themeToggleMob").addEventListener("click", toggleTheme);

// ---------------------------------------------------------------------------
// Modals & Focus Trap
// ---------------------------------------------------------------------------
function syncModalInert() {
  const appEl = document.querySelector(".app");
  if (!appEl) return;
  const welcomeOpen = !document.getElementById("welcomeModal").classList.contains("hidden");
  const scannerOpen = !document.getElementById("scannerModal").classList.contains("hidden");
  const anyOpen = welcomeOpen || scannerOpen;
  appEl.inert = anyOpen;
  if (anyOpen) appEl.setAttribute("aria-hidden", "true");
  else appEl.removeAttribute("aria-hidden");
}

function openWelcomeModal() {
  const modal = document.getElementById("welcomeModal");
  if (modal.classList.contains("hidden")) {
    lastFocusedBeforeModal = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  modal.classList.remove("hidden");
  syncModalInert();
  document.getElementById("welcomeRestoreBtn").focus();
}

function closeWelcomeModal(restoreFocus) {
  const modal = document.getElementById("welcomeModal");
  if (modal.classList.contains("hidden")) return;
  const focusInside = modal.contains(document.activeElement);
  modal.classList.add("hidden");
  syncModalInert();
  if (restoreFocus && focusInside) {
    const target = (lastFocusedBeforeModal && document.contains(lastFocusedBeforeModal) && lastFocusedBeforeModal !== document.body)
      ? lastFocusedBeforeModal
      : document.getElementById("goToCalcBtn");
    if (target && typeof target.focus === "function") target.focus();
  }
  lastFocusedBeforeModal = null;
}

function handleModalFocusTrap(modalEl, e) {
  if (e.key !== "Tab" || !modalEl || modalEl.classList.contains("hidden")) return false;
  const focusables = Array.from(modalEl.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
    .filter(el => el.offsetParent !== null);
  if (!focusables.length) return false;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey) {
    if (document.activeElement === first || !modalEl.contains(document.activeElement)) {
      e.preventDefault();
      last.focus();
      return true;
    }
  } else if (document.activeElement === last || !modalEl.contains(document.activeElement)) {
    e.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Camera Barcode Scanner
// ---------------------------------------------------------------------------
const scannerController = createBarcodeScannerController({
  modalEl: document.getElementById("scannerModal"),
  videoEl: document.getElementById("scannerVideo"),
  statusEl: document.getElementById("scannerStatus"),
  closeBtnEl: document.getElementById("closeScannerBtn"),
  triggerBtnEl: document.getElementById("openScannerBtn"),
  onDetected: (code) => {
    document.getElementById("foodSearchQuery").value = code;
    toast(`Code-barres détecté : ${code}`);
    runFoodSearch(true);
  },
  onUnsupported: (msg) => {
    document.getElementById("foodSearchStatus").textContent = msg;
  },
  onNotify: toast,
  onVisibilityChange: () => syncModalInert()
});

document.getElementById("openScannerBtn").addEventListener("click", () => scannerController.open());
document.getElementById("closeScannerBtn").addEventListener("click", () => scannerController.stop(true));
document.getElementById("scannerModal").addEventListener("click", (e) => {
  if (e.target.id === "scannerModal") scannerController.stop(true);
});
// Returns true when midnight passed since the last check.
function syncCurrentDay() {
  const todayNow = getTodayYmd();
  if (todayNow === lastKnownTodayYmd) return false;
  const logDateEl = document.getElementById("logDate");
  const mDateEl = document.getElementById("mDate");
  if (logDateEl && logDateEl.value === lastKnownTodayYmd) logDateEl.value = todayNow;
  if (mDateEl && mDateEl.value === lastKnownTodayYmd) mDateEl.value = todayNow;
  lastKnownTodayYmd = todayNow;
  dayType = loadInitialDayType();
  markTabsDirty("dash", "meta", "log");
  return true;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    scannerController.stop(false);
    flushPendingIdbSync();
    return;
  }
  if (syncCurrentDay()) renderActiveTab(false);
});
window.addEventListener("pagehide", () => {
  scannerController.stop(false);
  flushPendingIdbSync();
});

document.addEventListener("keydown", (e) => {
  const scannerModal = document.getElementById("scannerModal");
  const welcomeModal = document.getElementById("welcomeModal");
  if (scannerController.isOpen()) {
    if (e.key === "Escape") {
      scannerController.stop(true);
      return;
    }
    handleModalFocusTrap(scannerModal, e);
    return;
  }
  if (welcomeModal && !welcomeModal.classList.contains("hidden")) {
    if (e.key === "Escape") {
      closeWelcomeModal(true);
      return;
    }
    handleModalFocusTrap(welcomeModal, e);
  }
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
let cachedMeasuresChrono = null;
let cachedMeasuresRef = null;
let cachedMeasuresLen = -1;

function invalidateMeasuresCache() {
  cachedMeasuresChrono = null;
  cachedMeasuresRef = null;
  cachedMeasuresLen = -1;
}

function getMeasuresChronological() {
  if (cachedMeasuresChrono !== null && cachedMeasuresRef === measures && cachedMeasuresLen === measures.length) {
    return cachedMeasuresChrono;
  }
  cachedMeasuresChrono = [...measures].sort((a, b) => a.date.localeCompare(b.date));
  cachedMeasuresRef = measures;
  cachedMeasuresLen = measures.length;
  return cachedMeasuresChrono;
}

function getSelectedLogDate() {
  const el = document.getElementById("logDate");
  const val = el ? el.value : "";
  return isValidCalendarDate(val) ? val : getTodayYmd();
}

function getMealsForDate(ymd) {
  return meals.filter(m => (m.date || getTodayYmd()) === ymd);
}

// ---------------------------------------------------------------------------
// Demo Mode
// ---------------------------------------------------------------------------
function loadDemoData() {
  const hasRealData = !isDemoMode && (profile.configured || meals.length > 0 || measures.length > 0);
  if (hasRealData && !confirm("Remplacer vos données actuelles par des données de démonstration fictives ?")) {
    return;
  }
  const snap = createDemoSnapshot(getTodayYmd());
  userInteractedOnStartup = true;
  profile = snap.profile;
  dayType = snap.dayType;
  metaPhase = snap.metaPhase;
  phaseStartedAt = snap.phaseStartedAt || "";
  rotationIdx = snap.rotationIdx;
  meals = snap.meals;
  measures = snap.measures;
  invalidateMeasuresCache();
  checkedSteps = snap.checkedSteps;
  setBatchSelection(snap.batchSelection);
  savedFoods = snap.savedFoods;
  lastBackupIso = "";
  isDemoMode = true;
  backupReminderSnoozed = false;
  profileFormDirty = false;
  safeStorageRemove(STORAGE_KEYS.phaseSuggestDismissed);
  const saved = persistState();
  closeWelcomeModal(false);
  markAllTabsDirty();
  switchTab("dash");
  const clearBtn = document.getElementById("clearDemoBtn");
  if (clearBtn) clearBtn.focus();
  if (saved.ok) toast("Données de démonstration fictives chargées");
}

function clearDemoData(confirmNeeded = true) {
  if (confirmNeeded && !confirm("Effacer les données de démonstration pour repartir sur un profil vierge ?")) {
    return;
  }
  profile = { ...DEFAULT_PROFILE };
  dayType = "avg";
  metaPhase = "s1_s3";
  phaseStartedAt = "";
  rotationIdx = 0;
  meals = [];
  measures = [];
  invalidateMeasuresCache();
  checkedSteps = {};
  setBatchSelection(null);
  savedFoods = [];
  lastBackupIso = "";
  isDemoMode = false;
  backupReminderSnoozed = false;
  profileFormDirty = false;
  safeStorageRemove(STORAGE_KEYS.phaseSuggestDismissed);
  const saved = persistState();
  markAllTabsDirty();
  renderActiveTab(true);
  if (saved.ok) toast("Données de démonstration effacées");
}

// ---------------------------------------------------------------------------
// Dashboard & Banners
// ---------------------------------------------------------------------------
function isPhaseSuggestionSnoozed(curPhase, nextPhase) {
  const saved = safeStorageGetJson(STORAGE_KEYS.phaseSuggestDismissed, null);
  if (!saved || typeof saved !== "object") return false;
  if (saved.phase !== curPhase || saved.nextPhase !== (nextPhase || "")) return false;
  const until = Date.parse(saved.untilIso || "");
  return !Number.isNaN(until) && until > Date.now();
}

function snoozePhaseSuggestion(curPhase, nextPhase) {
  safeStorageSet(STORAGE_KEYS.phaseSuggestDismissed, JSON.stringify({
    phase: curPhase,
    nextPhase: nextPhase || "",
    untilIso: new Date(Date.now() + 7 * 86400000).toISOString()
  }));
}

function renderPhaseTimelineAndSuggestion(includeMeta = false) {
  const dashBanner = document.getElementById("phaseSuggestionBanner");
  const dashTxt = document.getElementById("phaseSuggestionTxt");
  const dashApplyBtn = document.getElementById("applyPhaseSuggestionBtn");
  const dashDismissBtn = document.getElementById("dismissPhaseSuggestionBtn");
  const updateMeta = includeMeta || activeTab === "meta";
  const metaTxt = updateMeta ? document.getElementById("phaseTimelineTxt") : null;
  const metaBox = updateMeta ? document.getElementById("metaPhaseSuggestionBox") : null;
  const metaBoxTxt = updateMeta ? document.getElementById("metaPhaseSuggestionTxt") : null;
  const metaApplyBtn = updateMeta ? document.getElementById("metaApplyPhaseBtn") : null;
  const startInput = updateMeta ? document.getElementById("phaseStartDateInput") : null;

  const info = evaluatePhaseTimeline({
    profile,
    metaPhase,
    phaseStartedAt,
    measures: getMeasuresChronological(),
    measuresSorted: true,
    todayYmd: getTodayYmd()
  });

  if (startInput && document.activeElement !== startInput) {
    startInput.value = phaseStartedAt || (info ? info.phaseStart : "");
  }

  if (!info) {
    if (metaTxt) metaTxt.textContent = "Configurez votre profil pour activer le suivi temporel des phases.";
    if (dashBanner) dashBanner.classList.add("hidden");
    if (metaBox) metaBox.classList.add("hidden");
    return;
  }

  if (metaTxt) {
    metaTxt.textContent = info.suggestion
      ? `Semaine ${info.weekInPlan} (${info.daysInPlan} j au total) · Phase active depuis ${info.daysInPhase} j — étape atteinte.`
      : `Semaine ${info.weekInPlan} (${info.daysInPlan} j au total) · Phase active depuis ${info.daysInPhase} j · Prochain point d'étape : ${info.nextMilestoneLabel} dans ${info.daysUntilNext} j.`;
  }

  if (info.suggestion) {
    const s = info.suggestion;
    const msgHtml = `<strong>${escapeHtml(s.title)} :</strong> ${escapeHtml(s.reason)}`;
    if (metaBox && metaBoxTxt && metaApplyBtn) {
      metaBoxTxt.innerHTML = msgHtml;
      metaApplyBtn.textContent = s.ctaLabel;
      metaApplyBtn.dataset.nextPhase = s.nextPhase || "";
      metaApplyBtn.classList.toggle("hidden", !s.nextPhase);
      metaBox.classList.remove("hidden");
    }
    if (dashBanner && dashTxt && dashApplyBtn && dashDismissBtn) {
      const snoozed = isPhaseSuggestionSnoozed(metaPhase, s.nextPhase);
      dashTxt.textContent = s.title;
      dashDismissBtn.dataset.nextPhase = s.nextPhase || "";
      dashBanner.classList.toggle("hidden", snoozed);
    }
  } else {
    if (dashBanner) dashBanner.classList.add("hidden");
    if (metaBox) metaBox.classList.add("hidden");
  }
}

function renderBanners(calc) {
  renderPhaseTimelineAndSuggestion();
  const hasAnyData = profile.configured || meals.length > 0 || measures.length > 0;
  document.getElementById("setupBanner").classList.toggle("hidden", profile.configured && calc !== null);
  document.getElementById("demoModeBanner").classList.toggle("hidden", !isDemoMode);

  const remindEl = document.getElementById("backupReminderBanner");
  const remindTextEl = document.getElementById("backupReminderTxt");
  if (!hasAnyData || isDemoMode || backupReminderSnoozed) {
    remindEl.classList.add("hidden");
    return;
  }
  const dismissedIso = safeStorageGet(STORAGE_KEYS.backupRemindDismissedAt) || "";
  if (dismissedIso) {
    const dt = Date.parse(dismissedIso);
    if (!Number.isNaN(dt) && Date.now() - dt < 24 * 3600 * 1000) {
      remindEl.classList.add("hidden");
      return;
    }
  }
  const status = shouldRemindBackup(lastBackupIso, 10);
  if (status.remind) {
    remindTextEl.innerHTML = status.daysSince === null
      ? "<strong>Pensez à sauvegarder :</strong> aucune sauvegarde <strong>.json</strong> enregistrée pour vos données locales."
      : `<strong>Rappel sauvegarde :</strong> votre dernière sauvegarde date de <strong>${status.daysSince} j</strong>.`;
    remindEl.classList.remove("hidden");
  } else {
    remindEl.classList.add("hidden");
  }
}

function dayTypeLabel(type) {
  return type === "train" ? "Training" : type === "off" ? "Off" : "Jour moyen";
}

function renderTodayRemaining(target, todayMeals) {
  const sum = (key) => todayMeals.reduce((s, m) => s + (m[key] || 0), 0);
  const eatenKcal = sum("kcal");
  const pct = (eaten, goal) => `${goal > 0 ? Math.min(100, (eaten / goal) * 100) : 0}%`;
  const setTxt = (id, txt) => { document.getElementById(id).textContent = txt; };

  const leftKcal = target ? Math.round(target.kcal - eatenKcal) : 0;
  setTxt("kpiKcalLabel", !target ? "Calories cibles" : leftKcal < 0 ? "Au-dessus de la cible" : "Il vous reste");
  setTxt("kpiKcal", target ? `${formatInt(Math.abs(leftKcal))} kcal` : "—");
  setTxt("kpiSub", target ? target.sub : "Chargez une sauvegarde ou configurez votre profil");
  setTxt("dashTodayTxt", target
    ? `${formatInt(eatenKcal)} / ${formatInt(target.kcal)} kcal enregistrées (${dayTypeLabel(dayType)})`
    : `${formatInt(eatenKcal)} kcal enregistrées aujourd'hui (profil non configuré)`);
  document.getElementById("dashTodayBar").style.width = pct(eatenKcal, target ? target.kcal : 0);

  [["P", "p"], ["L", "l"], ["G", "g"]].forEach(([id, key]) => {
    const eaten = Math.round(sum(key));
    const left = target ? target[key] - eaten : 0;
    setTxt(`kpi${id}`, !target ? "—" : left < 0 ? `+${-left} g` : `${left} g`);
    setTxt(`kpi${id}Sub`, target ? `${eaten} / ${target[key]} g` : "—");
    document.getElementById(`dashBar${id}`).style.width = pct(eaten, target ? target[key] : 0);
  });
}

function renderMealsProgressOnly(calc) {
  const todayYmd = getTodayYmd();
  const activeTarget = getTargetForDate(calc, dayType, todayYmd, todayYmd);
  const todayMeals = getMealsForDate(todayYmd);

  renderTodayRemaining(activeTarget, todayMeals);

  if (activeTab !== "log") return;

  const selYmd = getSelectedLogDate();
  const selMeals = selYmd === todayYmd ? todayMeals : getMealsForDate(selYmd);
  const selKcal = selMeals.reduce((s, m) => s + m.kcal, 0);
  const selP = selMeals.reduce((s, m) => s + (m.p || 0), 0);
  const selL = selMeals.reduce((s, m) => s + (m.l || 0), 0);
  const selG = selMeals.reduce((s, m) => s + (m.g || 0), 0);

  if (!activeTarget) {
    document.getElementById("kcalSummary").textContent = `${formatInt(selKcal)} kcal · ${Math.round(selP)}P / ${Math.round(selL)}L / ${Math.round(selG)}G (profil non configuré)`;
    document.getElementById("kcalBar").style.width = "0%";
    return;
  }
  const targetKcal = getTargetForDate(calc, dayType, selYmd, todayYmd).kcal;
  const selLabel = dayTypeLabel(selYmd === todayYmd ? dayType : "avg");
  const selPct = targetKcal > 0 ? Math.min(100, (selKcal / targetKcal) * 100) : 0;
  document.getElementById("kcalSummary").textContent =
    `${formatInt(selKcal)} / ${formatInt(targetKcal)} kcal (${selLabel}) · ${Math.round(selP)}P / ${Math.round(selL)}L / ${Math.round(selG)}G`;
  document.getElementById("kcalBar").style.width = selPct + "%";
}

function renderShellAndBanners(calc = computeTargets(profile, metaPhase)) {
  const brandSub = document.getElementById("brandProfileSub");
  renderBanners(calc);
  if (!calc) {
    brandSub.textContent = "Profil non configuré";
    document.getElementById("topbarMacroSub").textContent = "Aucune donnée chargée";
    return null;
  }
  const activeTarget = calc[dayType] || calc.avg;
  if (profile.configured) {
    const series = getMeasuresChronological();
    const currentWeight = series.length ? series[series.length - 1].weight : profile.weightKg;
    brandSub.textContent = `${isDemoMode ? "DÉMO · " : ""}${formatDec(profile.heightCm / 100, 2)} m · ${formatDec(currentWeight, 1)} → ${formatDec(profile.targetWeightKg, 1)} kg`;
  } else {
    brandSub.textContent = "Profil non configuré";
  }
  document.getElementById("topbarMacroSub").textContent =
    `${formatInt(activeTarget.kcal)} kcal · ${activeTarget.p}P / ${activeTarget.l}L / ${activeTarget.g}G`;
  return activeTarget;
}

function renderBrandAndDashboard() {
  const calc = computeTargets(profile, metaPhase);
  renderShellAndBanners(calc);

  document.querySelectorAll("#dayTypeSelector .pill").forEach(p => {
    const isActive = p.dataset.type === dayType;
    p.classList.toggle("active", isActive);
    p.setAttribute("aria-pressed", String(isActive));
  });

  renderQuickWeigh();
  renderMealsProgressOnly(calc);
}

// Shown only when a weigh-in is due; corrections are made in Mesures.
function renderQuickWeigh() {
  const due = isWeighInDue(measures);
  document.getElementById("quickWeighForm").classList.toggle("hidden", !due);
  if (!due) return;
  const last = getMeasuresChronological().at(-1);
  document.getElementById("quickWeighLast").textContent = last ? `dernière : ${formatDec(last.weight, 1)} kg` : "";
}

document.getElementById("quickWeighForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("quickWeighInput");
  const applyMeasures = (next) => {
    measures = next;
    invalidateMeasuresCache();
    const saved = persistState(["measures"]);
    markTabsDirty("dash", "meta", "measures");
    renderActiveTab(true);
    return saved.ok;
  };
  let entry;
  try {
    entry = validateMeasureEntry({ date: getTodayYmd(), weight: input.value }, measures.length);
  } catch (err) {
    toast(err.message);
    input.focus();
    return;
  }
  input.value = "";
  const ok = applyMeasures([...measures, entry]);
  document.getElementById("goToLogBtn").focus({ preventScroll: true }); // the card just disappeared
  toast(`Pesée ${ok ? "enregistrée" : "non enregistrée"} : ${formatDec(entry.weight, 1)} kg`, {
    actionLabel: "Annuler",
    onAction: () => {
      if (applyMeasures(measures.filter(m => m.id !== entry.id))) toast("Pesée annulée");
    }
  });
});

// ---------------------------------------------------------------------------
// Profile & Calculator Tab
// ---------------------------------------------------------------------------
const PROFILE_FIELD_IDS = [
  "pSex", "pAge", "pHeight", "pWeight", "pTargetWeight", "pStartDate",
  "pBodyFat", "pMuscle", "pLeanMass", "pUseKatch", "pActivity",
  "pTdeeOverride", "pTrainDays", "pDeficitTrain", "pDeficitOff",
  "pProtPerKg", "pFatPerKg"
];

let lastProfileErrorText = "";

function clearProfileFormError() {
  const errEl = document.getElementById("profileFormError");
  PROFILE_FIELD_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.removeAttribute("aria-invalid");
    if (el.getAttribute("aria-describedby") === "profileFormError") {
      el.removeAttribute("aria-describedby");
    }
  });
  if (errEl) {
    errEl.classList.add("hidden");
    errEl.textContent = "";
  }
  lastProfileErrorText = "";
}

function showProfileFormError(err, forceAnnounce = false, focusField = false) {
  const errEl = document.getElementById("profileFormError");
  const message = err && err.message ? String(err.message) : "Profil invalide.";
  const fieldId = err && err.fieldId ? err.fieldId : null;

  PROFILE_FIELD_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (id === fieldId) {
      el.setAttribute("aria-invalid", "true");
      el.setAttribute("aria-describedby", "profileFormError");
    } else {
      el.removeAttribute("aria-invalid");
      if (el.getAttribute("aria-describedby") === "profileFormError") {
        el.removeAttribute("aria-describedby");
      }
    }
  });

  if (errEl) {
    const wasHidden = errEl.classList.contains("hidden");
    if (forceAnnounce || wasHidden || message !== lastProfileErrorText) {
      errEl.textContent = message;
      errEl.classList.remove("hidden");
      lastProfileErrorText = message;
    }
  }

  if (focusField && fieldId) {
    const fieldEl = document.getElementById(fieldId);
    if (fieldEl && typeof fieldEl.focus === "function") {
      fieldEl.focus();
    }
  }
}

function restoreFocusAfterDelete(containerEl, itemSelector, deletedIndex, fallbackId) {
  const remaining = containerEl ? Array.from(containerEl.querySelectorAll(itemSelector)) : [];
  if (remaining.length > 0) {
    const targetIdx = Math.min(Math.max(0, deletedIndex), remaining.length - 1);
    remaining[targetIdx].focus();
    return;
  }
  const fallback = fallbackId ? document.getElementById(fallbackId) : null;
  if (fallback) fallback.focus();
}

function fillProfileForm(prof) {
  document.getElementById("pSex").value = prof.sex;
  document.getElementById("pAge").value = prof.age === null ? "" : prof.age;
  document.getElementById("pHeight").value = prof.heightCm === null ? "" : prof.heightCm;
  document.getElementById("pWeight").value = prof.weightKg === null ? "" : prof.weightKg;
  document.getElementById("pTargetWeight").value = prof.targetWeightKg === null ? "" : prof.targetWeightKg;
  document.getElementById("pStartDate").value = prof.startDate || "";
  document.getElementById("pBodyFat").value = prof.bodyFatPct === null ? "" : prof.bodyFatPct;
  document.getElementById("pMuscle").value = (prof.musclePct === null || prof.musclePct === undefined) ? "" : prof.musclePct;
  document.getElementById("pLeanMass").value = prof.leanMassKg === null ? "" : prof.leanMassKg;
  document.getElementById("pUseKatch").checked = Boolean(prof.useKatch);
  document.getElementById("pActivity").value = String(prof.activity);
  document.getElementById("pTdeeOverride").value = prof.tdeeOverride === null ? "" : prof.tdeeOverride;
  document.getElementById("pTrainDays").value = prof.trainDays;
  document.getElementById("pDeficitTrain").value = prof.deficitTrain;
  document.getElementById("pDeficitOff").value = prof.deficitOff;
  document.getElementById("pProtPerKg").value = prof.protPerKg;
  document.getElementById("pFatPerKg").value = prof.fatPerKg;
  clearProfileFormError();
  profileFormDirty = false;
}

function readProfileForm(markConfigured) {
  const optVal = (id) => {
    const v = document.getElementById(id).value.trim();
    return v === "" ? null : v;
  };
  return {
    configured: Boolean(markConfigured),
    sex: document.getElementById("pSex").value,
    age: optVal("pAge"),
    heightCm: optVal("pHeight"),
    weightKg: optVal("pWeight"),
    targetWeightKg: optVal("pTargetWeight"),
    startDate: optVal("pStartDate"),
    bodyFatPct: optVal("pBodyFat"),
    musclePct: optVal("pMuscle"),
    leanMassKg: optVal("pLeanMass"),
    useKatch: document.getElementById("pUseKatch").checked,
    activity: document.getElementById("pActivity").value,
    tdeeOverride: optVal("pTdeeOverride"),
    trainDays: document.getElementById("pTrainDays").value,
    deficitTrain: document.getElementById("pDeficitTrain").value,
    deficitOff: document.getElementById("pDeficitOff").value,
    protPerKg: document.getElementById("pProtPerKg").value,
    fatPerKg: document.getElementById("pFatPerKg").value
  };
}

function renderCalculatorPreview(prof) {
  const calc = computeTargets(prof, metaPhase);
  if (!calc) {
    document.getElementById("calcBmr").textContent = "—";
    document.getElementById("calcBmrMethod").textContent = "Renseignez votre profil";
    document.getElementById("calcTdee").textContent = "—";
    document.getElementById("calcTdeeMode").textContent = "Renseignez votre profil";
    document.getElementById("calcDeficit").textContent = "—";
    document.getElementById("calcDeficitSub").textContent = "—";
    document.getElementById("calcKcalAvg").textContent = "—";
    const emptyRow4 = `<tr role="row"><td role="cell" colspan="4" class="muted" style="text-align:center;padding:14px;">Renseignez votre profil ci-dessus ou restaurez une sauvegarde (.json) pour calculer vos cibles.</td></tr>`;
    const emptyRow6 = `<tr role="row"><td role="cell" colspan="6" class="muted" style="text-align:center;padding:14px;">Renseignez votre profil ci-dessus ou restaurez une sauvegarde (.json) pour calculer vos cibles.</td></tr>`;
    document.getElementById("calcFloorNote").classList.add("hidden");
    document.getElementById("macroSplitBody").innerHTML = emptyRow4;
    document.getElementById("cyclicSplitBody").innerHTML = emptyRow6;
    document.getElementById("metaPlanBody").innerHTML = emptyRow4;
    return;
  }
  document.getElementById("calcBmr").textContent = `${formatInt(calc.bmr)} kcal`;
  document.getElementById("calcBmrMethod").textContent = calc.leanKg !== null
    ? `${calc.bmrMethod} · LBM ${formatDec(calc.leanKg, 1)} kg`
    : calc.bmrMethod;
  document.getElementById("calcTdee").textContent = `${formatInt(calc.tdee)} kcal`;
  document.getElementById("calcTdeeMode").textContent = calc.hasManualTdee ? "Manuel" : "Auto (BMR × activité)";
  const floorNote = document.getElementById("calcFloorNote");
  floorNote.classList.toggle("hidden", !calc.raisedToMacros);
  floorNote.textContent = `Cible relevée à ${formatInt(calc.minKcal)} kcal minimum : c'est le total de vos protéines, de vos lipides et de 50 g de glucides. Le déficit réel est donc plus faible que celui demandé${calc.minKcal > calc.tdee ? ", et dépasse même votre maintenance : baissez les protéines ou les lipides (g/kg)" : ""}.`;
  const fmtDef = (d) => d >= 0 ? `-${formatInt(d)}` : `+${formatInt(Math.abs(d))}`;
  document.getElementById("calcDeficit").textContent = `${fmtDef(calc.deficit)} kcal/j`;
  document.getElementById("calcDeficitSub").textContent = `Training ${fmtDef(calc.deficitTrain)} / Off ${fmtDef(calc.deficitOff)} kcal`;
  document.getElementById("calcKcalAvg").textContent = `${formatInt(calc.kcalAvg)} kcal`;

  document.getElementById("macroSplitBody").innerHTML = `
    <tr role="row"><td role="cell" data-label="Macronutriment"><strong>Protéines</strong></td><td role="cell" data-label="Grammes / j" class="nums">${calc.p} g</td><td role="cell" data-label="Équiv. kcal" class="nums">${formatInt(calc.p * 4)} kcal</td><td role="cell" data-label="Part" class="nums">${calc.pPct} %</td></tr>
    <tr role="row"><td role="cell" data-label="Macronutriment"><strong>Lipides</strong></td><td role="cell" data-label="Grammes / j" class="nums">${calc.l} g</td><td role="cell" data-label="Équiv. kcal" class="nums">${formatInt(calc.l * 9)} kcal</td><td role="cell" data-label="Part" class="nums">${calc.lPct} %</td></tr>
    <tr role="row"><td role="cell" data-label="Macronutriment"><strong>Glucides</strong></td><td role="cell" data-label="Grammes / j" class="nums">${calc.g} g</td><td role="cell" data-label="Équiv. kcal" class="nums">${formatInt(calc.g * 4)} kcal</td><td role="cell" data-label="Part" class="nums">${calc.gPct} %</td></tr>
    <tr role="row"><td role="cell" data-label="Macronutriment"><strong>Total calculé</strong></td><td role="cell" data-label="Grammes / j" class="nums">—</td><td role="cell" data-label="Équiv. kcal" class="nums"><strong>${formatInt(calc.calcKcal)} kcal</strong></td><td role="cell" data-label="Part" class="nums">100 %</td></tr>
    <tr role="row"><td role="cell" data-label="Macronutriment"><strong>Arrondi opérationnel</strong></td><td role="cell" data-label="Grammes / j" class="nums">—</td><td role="cell" data-label="Équiv. kcal" class="nums"><strong>${formatInt(calc.kcalAvg)} kcal</strong></td><td role="cell" data-label="Part" class="nums">Cible</td></tr>
  `;

  document.getElementById("cyclicSplitBody").innerHTML = `
    <tr role="row"><td role="cell" data-label="Journée"><strong>Jour moyen</strong></td><td role="cell" data-label="Déficit" class="nums">${fmtDef(calc.avg.deficit)}</td><td role="cell" data-label="Cible" class="nums">${formatInt(calc.avg.kcal)} kcal</td><td role="cell" data-label="P" class="nums">${calc.avg.p} g</td><td role="cell" data-label="L" class="nums">${calc.avg.l} g</td><td role="cell" data-label="G" class="nums">${calc.avg.g} g</td></tr>
    <tr role="row"><td role="cell" data-label="Journée"><strong>Training (${calc.trainDays}×/sem)</strong></td><td role="cell" data-label="Déficit" class="nums">${fmtDef(calc.train.deficit)}</td><td role="cell" data-label="Cible" class="nums">${formatInt(calc.train.kcal)} kcal</td><td role="cell" data-label="P" class="nums">${calc.train.p} g</td><td role="cell" data-label="L" class="nums">${calc.train.l} g</td><td role="cell" data-label="G" class="nums">${calc.train.g} g</td></tr>
    <tr role="row"><td role="cell" data-label="Journée"><strong>Off (${calc.offDays}×/sem)</strong></td><td role="cell" data-label="Déficit" class="nums">${fmtDef(calc.off.deficit)}</td><td role="cell" data-label="Cible" class="nums">${formatInt(calc.off.kcal)} kcal</td><td role="cell" data-label="P" class="nums">${calc.off.p} g</td><td role="cell" data-label="L" class="nums">${calc.off.l} g</td><td role="cell" data-label="G" class="nums">${calc.off.g} g</td></tr>
  `;

  const midWeight = (prof.weightKg + prof.targetWeightKg) / 2;
  const baseAvg = calc.baseKcalAvg;
  const floorLow = Math.max(1200, round50(Math.max(calc.bmr * 1.1, baseAvg - 350)));
  const floorHigh = floorLow + 100;
  const plateau1Kcal = Math.max(1200, baseAvg - 175);
  const breakLow = round50(calc.tdee - 100);
  const breakHigh = round50(calc.tdee);
  const rowCls = (id) => metaPhase === id ? ' class="phase-row-active"' : "";
  const activeBadge = (id) => metaPhase === id ? ' <span class="recipe-badge accent">Actif</span>' : "";

  document.getElementById("metaPlanBody").innerHTML = `
    <tr${rowCls("s1_s3")} role="row"><td role="cell" data-label="Phase"><span><strong>S1–S3 (Stabilisation)</strong>${activeBadge("s1_s3")}</span></td><td role="cell" data-label="Apports" class="nums">${formatInt(baseAvg)} kcal/j</td><td role="cell" data-label="Déclencheur">Départ</td><td role="cell" data-label="Priorité">Filtrer les variations d'eau initiales, tendance lissée (EWMA) 14 j</td></tr>
    <tr${rowCls("plateau1")} role="row"><td role="cell" data-label="Phase"><span><strong>Plateau 1</strong>${activeBadge("plateau1")}</span></td><td role="cell" data-label="Apports" class="nums">-150 à -200 kcal/j (≈ ${formatInt(plateau1Kcal)} kcal)</td><td role="cell" data-label="Déclencheur">14–21 j sans baisse moyenne</td><td role="cell" data-label="Priorité">Prélever sur glucides/lipides, garder ${calc.p} g P intouchables</td></tr>
    <tr${rowCls("plateau2")} role="row"><td role="cell" data-label="Phase"><span><strong>Plateau 2 (Plancher)</strong>${activeBadge("plateau2")}</span></td><td role="cell" data-label="Apports" class="nums">-150 kcal max</td><td role="cell" data-label="Déclencheur">Vers mi-parcours (~${formatDec(midWeight, 1)} kg)</td><td role="cell" data-label="Priorité">Plancher estimé ~${formatInt(floorLow)}–${formatInt(floorHigh)} kcal/j</td></tr>
    <tr${rowCls("diet_break")} role="row"><td role="cell" data-label="Phase"><span><strong>Diet break (S8–S10)</strong>${activeBadge("diet_break")}</span></td><td role="cell" data-label="Apports" class="nums">${formatInt(breakLow)}–${formatInt(breakHigh)} kcal/j</td><td role="cell" data-label="Déclencheur">Fatigue / chute du NEAT ou des perfs</td><td role="cell" data-label="Priorité">7–14 j à maintenance</td></tr>
    <tr${rowCls("reverse")} role="row"><td role="cell" data-label="Phase"><span><strong>Reverse Exit</strong>${activeBadge("reverse")}</span></td><td role="cell" data-label="Apports" class="nums">+150 à +200 kcal/sem</td><td role="cell" data-label="Déclencheur">Objectif atteint (${formatDec(prof.targetWeightKg, 1)} kg)</td><td role="cell" data-label="Priorité">Remontée progressive en glucides vers maintenance</td></tr>
  `;
}

function updateLiveCalculatorPreview(isUserInput = false) {
  if (isUserInput) profileFormDirty = true;
  const raw = readProfileForm(false);
  if (raw.age === null && raw.heightCm === null && raw.weightKg === null && raw.targetWeightKg === null) {
    clearProfileFormError();
    renderCalculatorPreview(DEFAULT_PROFILE);
    return;
  }
  try {
    const candidate = validateProfile(raw, false);
    clearProfileFormError();
    renderCalculatorPreview(candidate);
  } catch (err) {
    showProfileFormError(err, false, false);
  }
}

PROFILE_FIELD_IDS.forEach(id => {
  const el = document.getElementById(id);
  el.addEventListener("input", () => updateLiveCalculatorPreview(true));
  el.addEventListener("change", () => updateLiveCalculatorPreview(true));
});

document.getElementById("useLastWeightBtn").addEventListener("click", () => {
  const series = getMeasuresChronological();
  if (!series.length) {
    toast("Aucune pesée enregistrée");
    return;
  }
  const last = series[series.length - 1];
  document.getElementById("pWeight").value = last.weight.toFixed(1);
  if (last.fat > 0) document.getElementById("pBodyFat").value = last.fat.toFixed(1);
  document.getElementById("pMuscle").value = last.muscle > 0 ? last.muscle.toFixed(1) : "";
  document.getElementById("pLeanMass").value = last.lean > 0 ? last.lean.toFixed(1) : "";
  updateLiveCalculatorPreview(true);
  toast("Dernière pesée reprise");
});

document.getElementById("saveProfileBtn").addEventListener("click", () => {
  try {
    const nextProfile = validateProfile(readProfileForm(true), true);
    let clearedDemo = false;
    if (isDemoMode) {
      if (!confirm("Quitter le mode démonstration et effacer les données fictives (repas, mesures, favoris, coches) avant d'appliquer ce profil ?")) {
        return;
      }
      meals = [];
      measures = [];
      invalidateMeasuresCache();
      checkedSteps = {};
      setBatchSelection(null);
      savedFoods = [];
      lastBackupIso = "";
      isDemoMode = false;
      phaseStartedAt = "";
      safeStorageRemove(STORAGE_KEYS.phaseSuggestDismissed);
      clearedDemo = true;
    }
    if (!nextProfile.startDate) {
      nextProfile.startDate = getTodayYmd();
      document.getElementById("pStartDate").value = nextProfile.startDate;
    }
    const phaseStartedChanged = !phaseStartedAt || clearedDemo;
    if (phaseStartedChanged) {
      phaseStartedAt = nextProfile.startDate;
    }
    userInteractedOnStartup = true;
    profileFormDirty = false;
    profile = nextProfile;
    clearProfileFormError();
    closeWelcomeModal(false);
    const saved = clearedDemo
      ? persistState()
      : persistState(phaseStartedChanged ? ["profile", "phaseStartedAt"] : ["profile"]);
    if (clearedDemo) {
      markAllTabsDirty();
    } else {
      markTabsDirty("dash", "meta", "log", "measures");
    }
    renderActiveTab(true);
    if (saved.ok) toast("Profil enregistré et appliqué");
  } catch (err) {
    showProfileFormError(err, true, true);
    toast(err.message);
  }
});

document.getElementById("resetProfileBtn").addEventListener("click", () => {
  if (!confirm("Réinitialiser le profil aux valeurs par défaut ?")) return;
  let clearedDemo = false;
  if (isDemoMode) {
    if (!confirm("Quitter le mode démonstration et effacer également les données fictives (repas, mesures, favoris, coches) ?")) {
      return;
    }
    meals = [];
    measures = [];
    invalidateMeasuresCache();
    checkedSteps = {};
    setBatchSelection(null);
    savedFoods = [];
    lastBackupIso = "";
    isDemoMode = false;
    clearedDemo = true;
  }
  profileFormDirty = false;
  phaseStartedAt = "";
  safeStorageRemove(STORAGE_KEYS.phaseSuggestDismissed);
  profile = { ...DEFAULT_PROFILE };
  const saved = clearedDemo
    ? persistState()
    : persistState(["profile", "phaseStartedAt"]);
  if (clearedDemo) {
    markAllTabsDirty();
  } else {
    markTabsDirty("dash", "meta", "log", "measures");
  }
  renderActiveTab(true);
  if (saved.ok) toast("Profil réinitialisé");
});

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
function renderBackupMeta() {
  document.getElementById("lastBackupDate").textContent = formatBackupDate(lastBackupIso);
  const savedGistId = safeStorageGet(STORAGE_KEYS.gistId) || "";
  const gistIdEl = document.getElementById("gistId");
  if (gistIdEl && document.activeElement !== gistIdEl) {
    gistIdEl.value = savedGistId;
  }
  const savedToken = safeStorageGet(STORAGE_KEYS.gistToken) || "";
  const tokenEl = document.getElementById("gistToken");
  const remEl = document.getElementById("gistRememberToken");
  if (tokenEl && document.activeElement !== tokenEl) {
    tokenEl.value = savedToken;
    if (remEl) remEl.checked = Boolean(savedToken);
  }
  renderRecoveryCard();
}

async function renderRecoveryCard() {
  const rejected = getRejectedEntries().length;
  const copy = await readSafetyCopy("beforeReset");
  document.getElementById("recoveryCard").classList.toggle("hidden", !rejected && !copy);
  document.getElementById("restoreBeforeResetBtn").classList.toggle("hidden", !copy);
  document.getElementById("exportRejectedBtn").classList.toggle("hidden", !rejected);
  document.getElementById("recoveryTxt").textContent = [
    copy ? `Copie d'avant la remise à zéro : ${copy.data.meals.length} repas, ${copy.data.measures.length} pesée(s).` : "",
    rejected ? `${rejected} entrée(s) illisible(s) mise(s) de côté : elles ne sont plus dans vos listes, mais vous pouvez les exporter.` : ""
  ].filter(Boolean).join(" ");
}

function renderTab(id) {
  if (id === "dash") {
    renderBrandAndDashboard();
  } else if (id === "meta") {
    syncPhasePills();
    renderPhaseTimelineAndSuggestion(true);
    if (!profileFormDirty) {
      fillProfileForm(profile);
      renderCalculatorPreview(profile);
    } else {
      updateLiveCalculatorPreview(false);
    }
  } else if (id === "menu") {
    renderMenuTab();
  } else if (id === "batch") {
    renderBatchTab();
  } else if (id === "log") {
    syncCalRangePills();
    renderQuickMealSelect();
    renderSavedFoods();
    renderMeals();
  } else if (id === "measures") {
    syncChartMetricPills();
    syncWeightRangePills();
    renderMeasuresTable();
    renderChart();
  } else if (id === "backup") {
    renderBackupMeta();
  }
  dirtyTabs.delete(id);
}

let tableWrapResizeTimer = null;
let lastChartViewportW = window.innerWidth;

function syncScrollableTableWraps() {
  if (typeof document === "undefined") return;
  document.querySelectorAll(".table-wrap").forEach(el => {
    const isScrollable = el.scrollWidth > el.clientWidth + 1;
    if (isScrollable) {
      el.setAttribute("tabindex", "0");
      el.setAttribute("role", "region");
    } else {
      el.removeAttribute("tabindex");
      el.removeAttribute("role");
    }
  });
}

function scheduleSyncScrollableTableWraps() {
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(syncScrollableTableWraps);
  } else {
    syncScrollableTableWraps();
  }
}

window.addEventListener("resize", () => {
  if (tableWrapResizeTimer) clearTimeout(tableWrapResizeTimer);
  tableWrapResizeTimer = setTimeout(() => {
    tableWrapResizeTimer = null;
    syncScrollableTableWraps();
    if (window.innerWidth === lastChartViewportW) return;
    lastChartViewportW = window.innerWidth;
    markTabsDirty("log", "measures");
    if (activeTab === "log") renderCalorieReport();
    if (activeTab === "measures") renderChart();
  }, 120);
});

function renderActiveTab(force = false) {
  if (force || dirtyTabs.has(activeTab)) {
    renderTab(activeTab);
  }
  if (activeTab !== "dash") {
    renderShellAndBanners();
  }
  scheduleSyncScrollableTableWraps();
}

function switchTab(id, isUserNav = true) {
  if (isUserNav) userInteractedOnStartup = true;
  syncCurrentDay();
  if (id !== "log") scannerController.stop(false);
  activeTab = id;
  document.querySelectorAll("section.tab").forEach(s => s.classList.remove("active"));
  document.getElementById("tab-" + id).classList.add("active");
  document.querySelectorAll("[data-tab]").forEach(b => {
    const isActive = b.dataset.tab === id;
    b.classList.toggle("active", isActive);
    if (isActive) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  if (dirtyTabs.has(id)) {
    renderTab(id);
  }
  if (isUserNav) {
    scrollAppToTop();
  }
  scheduleSyncScrollableTableWraps();
}

document.querySelectorAll("[data-tab]").forEach(btn => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
document.getElementById("goToCalcBtn").addEventListener("click", () => switchTab("meta"));
document.getElementById("goToLogBtn").addEventListener("click", () => {
  const logDateEl = document.getElementById("logDate");
  if (logDateEl.value !== getTodayYmd()) {
    logDateEl.value = getTodayYmd();
    markTabsDirty("log");
  }
  switchTab("log");
});
document.getElementById("goToBatchFromMenuBtn").addEventListener("click", () => switchTab("batch"));

document.getElementById("welcomeRestoreBtn").addEventListener("click", () => {
  closeWelcomeModal(true);
  document.getElementById("importFileInput").click();
});
document.getElementById("welcomeDemoBtn").addEventListener("click", loadDemoData);
document.getElementById("bannerRestoreBtn").addEventListener("click", () => {
  document.getElementById("importFileInput").click();
});
document.getElementById("clearDemoBtn").addEventListener("click", () => clearDemoData(true));
document.getElementById("loadDemoBackupBtn").addEventListener("click", loadDemoData);
document.getElementById("reminderExportBtn").addEventListener("click", () => exportBackupFile());
document.getElementById("reminderDismissBtn").addEventListener("click", () => {
  backupReminderSnoozed = true;
  safeStorageSet(STORAGE_KEYS.backupRemindDismissedAt, new Date().toISOString());
  document.getElementById("backupReminderBanner").classList.add("hidden");
});
document.getElementById("welcomeConfigBtn").addEventListener("click", () => {
  closeWelcomeModal(false);
  switchTab("meta");
  const firstInput = document.getElementById("pAge");
  if (firstInput) firstInput.focus();
});
document.getElementById("welcomeDismissBtn").addEventListener("click", () => closeWelcomeModal(true));

document.querySelectorAll("#dayTypeSelector .pill").forEach(p => {
  p.addEventListener("click", () => {
    dayType = p.dataset.type;
    persistState(["dayType"]);
    markTabsDirty("dash", "log");
    renderActiveTab(true);
  });
});

// ---------------------------------------------------------------------------
// Phases, Menu & Batch Cooking
// ---------------------------------------------------------------------------
function syncPhasePills() {
  const container = document.getElementById("metaPhasePills");
  if (!container.children.length) {
    container.innerHTML = META_PHASE_ORDER.map(id => {
      const p = META_PHASES[id];
      return `<button class="pill" data-phase="${escapeHtml(p.id)}" type="button">${escapeHtml(p.label)}</button>`;
    }).join("");
  }
  container.querySelectorAll("[data-phase]").forEach(btn => {
    const isActive = btn.dataset.phase === metaPhase;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });
}

function renderPhaseLine(scope) {
  const phase = getActivePhase(metaPhase);
  document.getElementById(`${scope}PhaseBadge`).textContent = `Phase : ${phase.label}`;
  document.getElementById(`${scope}PhaseHint`).textContent = phase.desc;
}

function setMetaPhase(phaseId) {
  if (!META_PHASES[phaseId]) return;
  const phaseChanged = phaseId !== metaPhase;
  if (phaseChanged) {
    phaseStartedAt = getTodayYmd();
    safeStorageRemove(STORAGE_KEYS.phaseSuggestDismissed);
  }
  metaPhase = phaseId;
  const saved = persistState(phaseChanged ? ["metaPhase", "phaseStartedAt"] : ["metaPhase"]);
  markTabsDirty("dash", "meta", "menu", "batch", "log");
  renderActiveTab(true);
  if (saved.ok) toast(`Phase appliquée : ${META_PHASES[phaseId].shortLabel}`);
}

// The home banner only names the suggestion; Plan shows the reason next to the phase choice.
function openPlanPhases() {
  switchTab("meta");
  const pills = document.getElementById("metaPhasePills");
  pills.scrollIntoView({ block: "center" });
  const active = pills.querySelector(".active");
  if (active) active.focus({ preventScroll: true });
}
document.getElementById("applyPhaseSuggestionBtn").addEventListener("click", openPlanPhases);
document.querySelectorAll("[data-goto-plan]").forEach(btn => btn.addEventListener("click", openPlanPhases));
document.getElementById("metaApplyPhaseBtn").addEventListener("click", (e) => {
  const next = e.currentTarget.dataset.nextPhase || "";
  if (next) setMetaPhase(next);
});
document.getElementById("dismissPhaseSuggestionBtn").addEventListener("click", (e) => {
  snoozePhaseSuggestion(metaPhase, e.currentTarget.dataset.nextPhase || "");
  document.getElementById("phaseSuggestionBanner").classList.add("hidden");
  toast("Suggestion reportée de 7 jours");
});
document.getElementById("phaseStartDateInput").addEventListener("change", (e) => {
  const val = e.target.value;
  if (!isValidCalendarDate(val)) return;
  phaseStartedAt = val;
  safeStorageRemove(STORAGE_KEYS.phaseSuggestDismissed);
  const saved = persistState(["phaseStartedAt"]);
  renderPhaseTimelineAndSuggestion(true);
  markTabsDirty("dash");
  if (saved.ok) toast("Date de début de phase mise à jour");
});

document.getElementById("metaPhasePills").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-phase]");
  if (btn) setMetaPhase(btn.dataset.phase);
});

function renderMenuCards(rot) {
  const batchHtml = rot.ordered.map((b, idx) => {
    const mult = idx === 0 ? 3 : 4;
    const lMac = getScaledRecipeMacros(b.lunch, metaPhase);
    const dMac = getScaledRecipeMacros(b.dinner, metaPhase);
    return `<div class="card" style="margin:0;background:var(--surface-2);">
      <h3>Lot ${escapeHtml(b.id)} — ${escapeHtml(b.days)} (×${mult})</h3>
      <p class="muted" style="margin:6px 0 4px;"><strong>Déjeuner :</strong> ${escapeHtml(b.lunch.title)}<br><span class="nums">${escapeHtml(formatMacrosBadge(lMac))} · ${b.lunch.prepMin + b.lunch.cookMin} min</span></p>
      <p class="muted" style="margin:6px 0 0;"><strong>Dîner :</strong> ${escapeHtml(b.dinner.title)}<br><span class="nums">${escapeHtml(formatMacrosBadge(dMac))} · ${b.dinner.prepMin + b.dinner.cookMin} min</span></p>
    </div>`;
  }).join("");
  const bfMac = getScaledRecipeMacros(rot.breakfast, metaPhase);
  const snMac = getScaledRecipeMacros(rot.snack, metaPhase);
  const breakfastHtml =
    `<div class="card" style="margin:0;background:var(--surface-2);">
      <h3>Petit-déjeuner — ${escapeHtml(rot.breakfast.name)} (×7)</h3>
      <p class="muted" style="margin:4px 0;">${escapeHtml(summarizeIngredients(rot.breakfast.ingredients, metaPhase))}</p>
      <p class="muted nums" style="margin:4px 0 0;">${escapeHtml(formatMacrosBadge(bfMac))} · ${rot.breakfast.prepMin} min</p>
    </div>`;
  const snackHtml =
    `<div class="card" style="margin:0;background:var(--surface-2);">
      <h3>Collation — ${escapeHtml(rot.snack.name)} (×7)</h3>
      <p class="muted" style="margin:4px 0;">${escapeHtml(summarizeIngredients(rot.snack.ingredients, metaPhase))}</p>
      <p class="muted nums" style="margin:4px 0 0;">${escapeHtml(formatMacrosBadge(snMac))} · ${rot.snack.prepMin} min</p>
    </div>`;
  document.getElementById("menuOutput").innerHTML = batchHtml + breakfastHtml + snackHtml;
}

function renderCoursesJson(rot) {
  const phase = getActivePhase(metaPhase);
  const batchGroups = [
    { ingredients: rot.ordered[0].lunch.ingredients, mult: 3 },
    { ingredients: rot.ordered[0].dinner.ingredients, mult: 3 },
    { ingredients: rot.ordered[1].lunch.ingredients, mult: 4 },
    { ingredients: rot.ordered[1].dinner.ingredients, mult: 4 }
  ];
  const bfGroups = [{ ingredients: rot.breakfast.ingredients, mult: 7 }];
  const snGroups = [{ ingredients: rot.snack.ingredients, mult: 7 }];
  const batchList = aggregateIngredients(batchGroups, metaPhase);
  const bfList = aggregateIngredients(bfGroups, metaPhase);
  const snList = aggregateIngredients(snGroups, metaPhase);
  const titleSuffix = phase.id !== "s1_s3" ? ` (${phase.shortLabel})` : "";
  const payload = {
    title: `Courses — Rotation ${rotationIdx + 1}${titleSuffix}`,
    phase: phase.label,
    sections: {
      batch: batchList,
      petit_dejeuner: bfList,
      collation: snList
    },
    items: aggregateIngredients([...batchGroups, ...bfGroups, ...snGroups], metaPhase)
  };
  document.getElementById("jsonBox").value = JSON.stringify(payload, null, 2);

  const readableWrap = document.getElementById("readableCoursesWrap");
  if (readableWrap) {
    const sectionBlock = (title, items) =>
      `<div><h4>${escapeHtml(title)}</h4><div class="ing-chips">${items.map(txt => `<span class="ing-chip nums">${escapeHtml(txt)}</span>`).join("")}</div></div>`;
    readableWrap.innerHTML = `<div class="courses-readable-grid">
      ${sectionBlock("Batch (Lots A ×3 & B ×4)", batchList)}
      ${sectionBlock(`Petit-déjeuner — ${rot.breakfast.name} (×7)`, bfList)}
      ${sectionBlock(`Collation — ${rot.snack.name} (×7)`, snList)}
    </div>`;
  }
}

function buildRecipeDetailsBody(mult, recipe, stepPrefix, lotGroup) {
  const phase = getActivePhase(metaPhase);
  const ingHtml = recipe.ingredients.map(ing => {
    const adj = getPhaseAdjustedQty(ing, metaPhase);
    const total = formatQty(adj * mult, ing.unit);
    const per = formatQty(adj, ing.unit);
    const baseDiff = (phase.id !== "s1_s3" && Math.abs(adj - ing.qty) > 0.001)
      ? ` · base ${formatQty(ing.qty * mult, ing.unit)}`
      : "";
    const note = ing.note ? ` · ${escapeHtml(ing.note)}` : "";
    const cook = getIngredientCookInfo(ing.item, recipe);
    const cookBadge = cook
      ? ` <span class="ing-cook-meta${cook.tempC ? " oven" : ""} nums">${cook.tempC ? `Four ${cook.tempC} °C · ` : ""}${escapeHtml(cook.method)} · ${escapeHtml(cook.duration)}</span>`
      : "";
    return `<li><strong class="nums">${escapeHtml(total)}</strong> ${escapeHtml(ing.item)} <span class="muted nums">(${escapeHtml(per)}/portion${escapeHtml(baseDiff)}${note})</span>${cookBadge}</li>`;
  }).join("");
  const phaseBanner = phase.id !== "s1_s3"
    ? `<p class="muted" style="margin:6px 0 0;">Quantités ajustées pour la phase <strong>${escapeHtml(phase.label)}</strong> (protéines &amp; légumes inchangés). Macros affichées : estimation ajustée à la phase.</p>`
    : "";
  const seasoningHtml = recipe.seasoning
    ? `<div class="recipe-section-title">Assaisonnement (par portion — ×${mult} pour le lot)</div><p class="muted" style="margin:0;">${escapeHtml(recipe.seasoning)}</p>`
    : "";
  const stepsHtml = recipe.steps.map((st, idx) => {
    const id = `${stepPrefix}_${idx}`;
    const isChecked = Boolean(checkedSteps[id]);
    return `<li><label class="step-check-item${isChecked ? " is-done" : ""}"><input type="checkbox" data-step-id="${escapeHtml(id)}" data-lot-group="${escapeHtml(lotGroup)}" ${isChecked ? "checked" : ""} /><span class="step-check-txt">${escapeHtml(st)}</span></label></li>`;
  }).join("");
  return `<div class="recipe-body">
    ${phaseBanner}
    <div class="recipe-section-title">Ingrédients (total ×${mult})</div>
    <ul class="recipe-ing-list">${ingHtml}</ul>
    ${seasoningHtml}
    <div class="recipe-section-title">Préparation &amp; cuisson</div>
    <ol class="recipe-steps checkable">${stepsHtml}</ol>
    <div class="recipe-section-title">Conservation &amp; réchauffage</div>
    <p class="recipe-storage">${escapeHtml(recipe.storage)}</p>
  </div>`;
}

function renderInlineRecipeBlock(label, mult, recipe, isOpen, stepPrefix, lotGroup) {
  const timeTxt = typeof recipe.cookMin === "number"
    ? `${recipe.prepMin} min prép · ${recipe.cookMin} min cuisson`
    : `${recipe.prepMin} min prép`;
  const appBadge = recipe.appliance ? `<span class="recipe-badge">${escapeHtml(recipe.appliance)}</span>` : "";
  const phase = getActivePhase(metaPhase);
  const phaseBadge = phase.id !== "s1_s3" ? `<span class="recipe-badge accent">${escapeHtml(phase.shortLabel)}</span>` : "";
  const scaledMac = getScaledRecipeMacros(recipe, metaPhase);
  return `<details class="recipe-inline"${isOpen ? " open" : ""}>
    <summary>
      <span>${escapeHtml(label)}</span>
      <span class="recipe-chev" aria-hidden="true">▸</span>
    </summary>
    <div style="padding:0 14px 8px;" class="recipe-badges">
      <span class="recipe-badge accent">×${mult}</span>
      ${phaseBadge}
      ${appBadge}
      <span class="recipe-badge nums">${escapeHtml(timeTxt)}</span>
      <span class="recipe-badge nums">${escapeHtml(formatMacrosBadge(scaledMac))}</span>
    </div>
    ${buildRecipeDetailsBody(mult, recipe, stepPrefix, lotGroup)}
  </details>`;
}

function renderIngChips(groups) {
  const items = aggregateIngredients(groups, metaPhase);
  if (!items.length) return `<p class="muted" style="margin:6px 0 0;">Aucun féculent long détecté sur cette rotation.</p>`;
  return `<div class="ing-chips">${items.map(txt => `<span class="ing-chip nums">${escapeHtml(txt)}</span>`).join("")}</div>`;
}

function renderStarchCookingGuide(starchGroups) {
  const map = new Map();
  starchGroups.forEach(({ ingredients, mult, recipe }) => {
    ingredients.forEach(ing => {
      const key = `${ing.item.trim().toLowerCase()}|${ing.unit}`;
      const prev = map.get(key);
      const addQty = getPhaseAdjustedQty(ing, metaPhase) * mult;
      if (prev) prev.qty += addQty;
      else map.set(key, { item: ing.item.trim(), qty: addQty, unit: ing.unit, cook: getIngredientCookInfo(ing.item, recipe) });
    });
  });
  const entries = Array.from(map.values());
  if (!entries.length) {
    return `<p class="muted" style="margin:6px 0 0;">Aucun féculent long détecté sur cette rotation.</p>`;
  }
  return `<div class="cook-guide-list">${entries.map(entry => {
    const cook = entry.cook;
    const badges = cook
      ? `${cook.tempC ? `<span class="recipe-badge accent nums">Four ${cook.tempC} °C</span>` : ""}<span class="recipe-badge">${escapeHtml(cook.method)}</span><span class="recipe-badge nums">${escapeHtml(cook.duration)}</span>`
      : `<span class="recipe-badge">Selon recette</span>`;
    return `<div class="cook-guide-item">
      <span class="cook-guide-name nums">${escapeHtml(entry.item)} : ${escapeHtml(formatQty(entry.qty, entry.unit))}</span>
      <span class="cook-guide-badges">${badges}</span>
    </div>`;
  }).join("")}</div>`;
}

function updateBatchProgressOnly() {
  const checkboxes = Array.from(document.querySelectorAll('#batchChecklist input[type="checkbox"][data-step-id]'));
  const doneCount = checkboxes.filter(input => input.checked).length;
  const total = checkboxes.length;
  document.getElementById("batchProgTxt").textContent = `${doneCount} / ${total} étapes cochées`;
  document.getElementById("batchProgBar").style.width = (total ? (doneCount / total) * 100 : 0) + "%";
  const groups = new Map();
  checkboxes.forEach(input => {
    const group = input.dataset.lotGroup;
    if (group) {
      const counts = groups.get(group) || { done: 0, total: 0 };
      counts.total++;
      if (input.checked) counts.done++;
      groups.set(group, counts);
    }
    const item = input.closest(".step-check-item");
    if (item) item.classList.toggle("is-done", input.checked);
  });
  document.querySelectorAll("#batchChecklist [data-lot-prog]").forEach(badge => {
    const counts = groups.get(badge.dataset.lotProg) || { done: 0, total: 0 };
    badge.textContent = `${counts.done} / ${counts.total}`;
    badge.classList.toggle("accent", counts.total > 0 && counts.done === counts.total);
  });
}

function formatBatchDuration(min) {
  if (min < 60) return `~${min} min`;
  const rest = min % 60;
  return `~${Math.floor(min / 60)} h${rest ? ` ${String(rest).padStart(2, "0")}` : ""}`;
}

function renderBatchChecklist(rot) {
  const phase = getActivePhase(metaPhase);
  const dishes = getBatchDishes(rot, batchSelection);
  const mains = dishes.filter(d => d.lotIdx !== null);
  const light = dishes.filter(d => d.lotIdx === null);
  const bySlot = new Map(dishes.map(d => [d.id, d.recipe]));
  const lots = rot.ordered
    .map((lot, idx) => ({ id: lot.id, mult: idx === 0 ? 3 : 4, dishes: mains.filter(d => d.lotIdx === idx) }))
    .filter(lot => lot.dishes.length > 0);
  const batchGroups = mains.map(d => ({ ingredients: d.recipe.ingredients, mult: d.mult, recipe: d.recipe }));
  const pickStarches = (recipe) =>
    recipe.ingredients.filter(ing => STARCH_KEYWORDS.some(kw => ing.item.toLowerCase().includes(kw)));
  const starchGroups = batchGroups
    .map(grp => ({ mult: grp.mult, recipe: grp.recipe, ingredients: pickStarches(grp.recipe) }))
    .filter(grp => grp.ingredients.length > 0);
  const starchByLot = lots
    .map(lot => ({ id: lot.id, names: lot.dishes.flatMap(d => pickStarches(d.recipe).map(ing => ing.item.toLowerCase())) }))
    .filter(lot => lot.names.length > 0)
    .map(lot => `Lot ${lot.id} : ${lot.names.join(" + ")}`)
    .join(" · ");

  const ovenTemps = Array.from(new Set(
    mains.map(d => d.recipe.tempC).filter(t => typeof t === "number" && t > 0)
  )).sort((x, y) => x - y);
  const ovenTxt = ovenTemps.length
    ? `Préchauffer le four à ${ovenTemps.map(t => t + " °C").join(" puis ")} et chemiser les plaques de cuisson.`
    : "Sortir poêles, casseroles, panier vapeur et boîtes hermétiques (pas de four requis pour cette sélection).";

  const scopeTxt = [
    ...lots.map(lot => `Lot ${lot.id} (×${lot.mult})`),
    ...light.map(d => `${d.id === "breakfast" ? "Petit-déj" : "Collation"} (×${d.mult})`)
  ].join(" + ");
  document.getElementById("batchMetaTxt").textContent =
    `Rotation #${rotationIdx + 1} · Phase ${phase.label} · ${dishes.length} plat${dishes.length > 1 ? "s" : ""} sur ${BATCH_SLOTS.length} · ${scopeTxt} · Durée parallèle estimée : ${formatBatchDuration(estimateBatchMinutes(dishes))}.`;

  const boxChip = (mult, label, dish, isLotB) => {
    if (dishHasTuna(dish)) {
      return `<span class="ing-chip nums">${mult} boîtes ${escapeHtml(label)} (thon : 2 j max au frigo, congélation déconseillée)</span>`;
    }
    const suffix = isLotB ? "(frigo / congél. si > 3 j)" : "(frigo)";
    return `<span class="ing-chip nums">${mult} boîtes ${escapeHtml(label)} ${suffix}</span>`;
  };
  const mealLabel = (d) => d.meal === "lunch" ? "Déjeuner" : "Dîner";
  const recipeBlock = (slot, mult, stepPrefix, lotGroup, label = `Voir / masquer la recette complète (×${mult})`) =>
    bySlot.has(slot) ? renderInlineRecipeBlock(label, mult, bySlot.get(slot), batchDetailsExpanded, stepPrefix, lotGroup) : "";
  const recipeStep = (slot, title, mult, html) => {
    const recipe = bySlot.get(slot);
    return recipe && {
      title: `${title} (×${mult}, ${recipe.prepMin + recipe.cookMin} min)`,
      summary: recipe.title,
      isRecipeLot: true,
      extraHtml: html
    };
  };
  // 15 min for the 4 main dishes, scaled down for smaller sessions
  const handlingMin = Math.max(5, Math.round((15 * mains.length / 4) / 5) * 5);

  // Step ids stay tied to their dish (they key the saved ticks); only the displayed numbers follow the selection.
  const steps = [
    mains.length > 0 && {
      id: "s1",
      title: `Mise en place, pesées & préchauffage (~${handlingMin} min)`,
      summary: `${ovenTxt} Produits bruts à sortir et peser pour ${lots.map(lot => `Lot ${lot.id} (×${lot.mult})`).join(" et ")} :`,
      extraHtml: `<div class="batch-step-body">${renderIngChips(batchGroups)}</div>`
    },
    starchGroups.length > 0 && {
      id: "s2",
      title: "Féculents & bases longues",
      summary: `Lancer en parallèle la cuisson des féculents (${starchByLot}) :`,
      extraHtml: `<div class="batch-step-body">${renderStarchCookingGuide(starchGroups)}</div>`
    },
    { id: "s3", ...recipeStep("a_lunch", "Lot A — Déjeuner", 3, recipeBlock("a_lunch", 3, "s3", "s3")) },
    { id: "s4", ...recipeStep("a_dinner", "Lot A — Dîner", 3, recipeBlock("a_dinner", 3, "s4", "s4")) },
    { id: "s5", ...recipeStep("b_lunch", "Lot B — Déjeuner", 4, recipeBlock("b_lunch", 4, "s5", "s5")) },
    { id: "s6", ...recipeStep("b_dinner", "Lot B — Dîner", 4, recipeBlock("b_dinner", 4, "s6", "s6")) },
    mains.length > 0 && {
      id: "s7",
      title: `Refroidissement & mise en boîtes (~${handlingMin} min)`,
      summary: "Répartir en contenants peu profonds, laisser tiédir < 30–60 min et réfrigérer sous 2 h (≤ 4 °C).",
      extraHtml: `<div class="batch-step-body"><div class="ing-chips">
        ${mains.map(d => boxChip(d.mult, `${mealLabel(d)} Lot ${rot.ordered[d.lotIdx].id}`, d.recipe, d.lotIdx === 1)).join("")}
      </div></div>`
    },
    light.length > 0 && {
      id: "s8",
      title: `Bases ${light.map(d => `${d.id === "breakfast" ? "Petit-déjeuner" : "Collations"} (×${d.mult})`).join(" & ")} (~${light.reduce((sum, d) => sum + d.recipe.prepMin, 0)} min)`,
      summary: light.map(d => d.recipe.name).join(" · "),
      isRecipeLot: true,
      extraHtml:
        recipeBlock("breakfast", 7, "s8_bf", "s8", `Petit-déjeuner — ${rot.breakfast.name} (×7)`) +
        recipeBlock("snack", 7, "s8_sn", "s8", `Collation — ${rot.snack.name} (×7)`)
    }
  ].filter(s => s && s.title);

  document.getElementById("toggleAllBatchDetailsBtn").textContent = batchDetailsExpanded ? "Tout replier" : "Tout déplier";
  document.getElementById("batchChecklist").innerHTML = steps.map((s, idx) => {
    const headTxt = `<span class="batch-step-head-txt"><strong>${idx + 1}. ${escapeHtml(s.title)}</strong><span class="step-meta">${escapeHtml(s.summary)}</span></span>`;
    const head = s.isRecipeLot
      ? `<div class="batch-step-head">${headTxt}<span class="recipe-badge nums" data-lot-prog="${s.id}"></span></div>`
      : `<label class="batch-step-head"><input type="checkbox" data-step-id="${escapeHtml(s.id)}" ${checkedSteps[s.id] ? "checked" : ""} />${headTxt}</label>`;
    return `<div class="batch-step-card">${head}${s.extraHtml}</div>`;
  }).join("");
  if (!batchDetailsExpanded) {
    // Only the next recipe to cook is open
    const next = [...document.querySelectorAll("#batchChecklist details.recipe-inline")].find(d => d.querySelector("input:not(:checked)"));
    if (next) next.open = true;
  }
  updateBatchProgressOnly();
}

function renderMenuTab() {
  renderPhaseLine("menu");
  const rot = getActiveMenuRotation(rotationIdx);
  renderMenuCards(rot);
  renderCoursesJson(rot);
}

function renderBatchTab() {
  renderPhaseLine("batch");
  const rot = getActiveMenuRotation(rotationIdx);
  const picking = batchSelection === null || batchDraft !== null;
  document.getElementById("batchPicker").classList.toggle("hidden", !picking);
  document.getElementById("batchRecipeView").classList.toggle("hidden", picking);
  document.getElementById("batchViewActions").classList.toggle("hidden", picking);
  if (picking) renderBatchPicker(rot);
  else renderBatchChecklist(rot);
}

function renderBatchPicker(rot) {
  if (!batchDraft) batchDraft = new Set(batchSelection || BATCH_SLOTS.map(s => s.id));
  const groups = [
    ...rot.ordered.map((lot, idx) => ({ title: `Lot ${lot.id} — ${lot.days}`, lotIdx: idx })),
    { title: "Petit-déjeuner et collation — 7 jours", lotIdx: null }
  ];
  const labels = { lunch: "Déjeuner", dinner: "Dîner", breakfast: "Petit-déjeuner", snack: "Collation" };
  const dishes = getBatchDishes(rot, BATCH_SLOTS.map(s => s.id));
  document.getElementById("batchPickerList").innerHTML = groups.map(g => `<fieldset class="batch-pick-group">
    <legend>${escapeHtml(g.title)}</legend>
    ${dishes.filter(d => d.lotIdx === g.lotIdx).map(d => {
      const min = d.recipe.prepMin + (d.recipe.cookMin || 0);
      return `<div class="batch-step-card"><label class="batch-step-head"><input type="checkbox" data-batch-slot="${d.id}" /><span class="batch-step-head-txt"><strong>${labels[d.meal]} — ${escapeHtml(d.recipe.title || d.recipe.name)}</strong><span class="step-meta nums">×${d.mult} portions · ${min} min · ${escapeHtml(formatMacrosBadge(getScaledRecipeMacros(d.recipe, metaPhase)))}</span></span></label></div>`;
    }).join("")}
  </fieldset>`).join("");
  syncBatchPicker();
}

function syncBatchPicker() {
  document.querySelectorAll("#batchPickerList [data-batch-slot]").forEach(input => {
    input.checked = batchDraft.has(input.dataset.batchSlot);
  });
  const dishes = getBatchDishes(getActiveMenuRotation(rotationIdx), [...batchDraft]);
  const n = dishes.length;
  document.getElementById("batchPickerCount").textContent = n
    ? `${n} plat${n > 1 ? "s" : ""} sélectionné${n > 1 ? "s" : ""} · ${formatBatchDuration(estimateBatchMinutes(dishes))}`
    : "Sélectionnez au moins un plat pour valider.";
  document.getElementById("validateBatchBtn").disabled = n === 0;
}

function showBatchView() {
  renderBatchTab();
  scrollAppToTop();
  document.getElementById("batchTitle").focus({ preventScroll: true });
}

document.getElementById("batchPickerList").addEventListener("change", (e) => {
  const slot = e.target.dataset.batchSlot;
  if (!slot) return;
  if (e.target.checked) batchDraft.add(slot);
  else batchDraft.delete(slot);
  syncBatchPicker();
});

document.getElementById("batchPresets").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-batch-preset]");
  if (!btn) return;
  const preset = btn.dataset.batchPreset;
  batchDraft = new Set(BATCH_SLOTS
    .filter(s => preset === "all" || (preset === "mains" && s.lotIdx !== null))
    .map(s => s.id));
  syncBatchPicker();
});

document.getElementById("validateBatchBtn").addEventListener("click", () => {
  const next = BATCH_SLOTS.map(s => s.id).filter(id => batchDraft.has(id));
  if (!next.length) return;
  // Shared steps (weighing, starches, boxing) cover other ingredients once the dishes change
  const changed = batchSelection !== null && batchSelection.join() !== next.join();
  if (changed) ["s1", "s2", "s7"].forEach(id => { delete checkedSteps[id]; });
  setBatchSelection(next);
  const saved = persistState(changed ? ["batchSelection", "checkedSteps"] : ["batchSelection"]);
  showBatchView();
  if (saved.ok) toast(`Batch prêt : ${next.length} plat${next.length > 1 ? "s" : ""}`);
});

document.getElementById("editBatchSelectionBtn").addEventListener("click", () => {
  batchDraft = new Set(batchSelection);
  showBatchView();
});

document.getElementById("toggleAllBatchDetailsBtn").addEventListener("click", () => {
  batchDetailsExpanded = !batchDetailsExpanded;
  document.querySelectorAll("#batchChecklist details.recipe-inline").forEach(d => { d.open = batchDetailsExpanded; });
  document.getElementById("toggleAllBatchDetailsBtn").textContent = batchDetailsExpanded ? "Tout replier" : "Tout déplier";
});

document.getElementById("batchChecklist").addEventListener("change", (e) => {
  const id = e.target.dataset.stepId;
  if (!id) return;
  checkedSteps[id] = Boolean(e.target.checked);
  persistState(["checkedSteps"]);
  updateBatchProgressOnly();
});

document.getElementById("resetBatchBtn").addEventListener("click", () => {
  checkedSteps = {};
  persistState(["checkedSteps"]);
  document.querySelectorAll('#batchChecklist input[type="checkbox"][data-step-id]').forEach(input => {
    input.checked = false;
  });
  updateBatchProgressOnly();
});
document.getElementById("genMenuBtn").addEventListener("click", () => {
  rotationIdx++;
  setBatchSelection(null);
  checkedSteps = {}; // ticks belong to the previous dishes
  const saved = persistState(["rotationIdx", "batchSelection", "checkedSteps"]);
  markTabsDirty("menu", "batch", "log");
  renderActiveTab(true);
  if (saved.ok) toast("Nouvelle rotation générée");
});
document.getElementById("copyJsonBtn").addEventListener("click", () => {
  copyText(document.getElementById("jsonBox").value, "JSON copié pour Google Keep Notes");
});

// ---------------------------------------------------------------------------
// Quick-log & Calorie Report
// ---------------------------------------------------------------------------
function resolveWeeklyMealOption(value) {
  if (!value || typeof value !== "string") return null;
  const rot = getActiveMenuRotation(rotationIdx);
  if (value === "rot:bf") return { label: `Petit-déj — ${rot.breakfast.name}`, recipe: rot.breakfast, slot: "petit_dej" };
  if (value === "rot:a:lunch") return { label: `Lot A Déjeuner — ${rot.ordered[0].lunch.title}`, recipe: rot.ordered[0].lunch, slot: "dejeuner" };
  if (value === "rot:a:dinner") return { label: `Lot A Dîner — ${rot.ordered[0].dinner.title}`, recipe: rot.ordered[0].dinner, slot: "diner" };
  if (value === "rot:b:lunch") return { label: `Lot B Déjeuner — ${rot.ordered[1].lunch.title}`, recipe: rot.ordered[1].lunch, slot: "dejeuner" };
  if (value === "rot:b:dinner") return { label: `Lot B Dîner — ${rot.ordered[1].dinner.title}`, recipe: rot.ordered[1].dinner, slot: "diner" };
  if (value === "rot:sn") return { label: `Collation — ${rot.snack.name}`, recipe: rot.snack, slot: "collation" };
  const parts = value.split(":");
  if (parts[0] === "all" && parts[1] === "batch") {
    const bi = Number(parts[2]);
    const slotKey = parts[3] === "dinner" ? "dinner" : "lunch";
    const batch = mainBatches[bi];
    if (!batch) return null;
    return {
      label: `${slotKey === "lunch" ? "Déjeuner" : "Dîner"} — ${batch[slotKey].title}`,
      recipe: batch[slotKey],
      slot: slotKey === "lunch" ? "dejeuner" : "diner"
    };
  }
  if (parts[0] === "all" && parts[1] === "bf") {
    const r = breakfastRotations[Number(parts[2])];
    return r ? { label: `Petit-déj — ${r.name}`, recipe: r, slot: "petit_dej" } : null;
  }
  if (parts[0] === "all" && parts[1] === "sn") {
    const r = snackRotations[Number(parts[2])];
    return r ? { label: `Collation — ${r.name}`, recipe: r, slot: "collation" } : null;
  }
  return null;
}

function updateQuickMealPreview() {
  const sel = document.getElementById("quickMealSelect");
  const portEl = document.getElementById("quickMealPortions");
  const prevEl = document.getElementById("quickMealPreview");
  if (!sel || !portEl || !prevEl) return;
  const resolved = resolveWeeklyMealOption(sel.value);
  const mult = Number(portEl.value) || 1;
  if (!resolved) {
    prevEl.textContent = "—";
    return;
  }
  const m = getScaledRecipeMacros(resolved.recipe, metaPhase);
  const phase = getActivePhase(metaPhase);
  const phaseNote = phase.id !== "s1_s3" ? ` · estimation phase ${phase.shortLabel}` : "";
  prevEl.textContent = `Aperçu (×${formatQtyNumber(mult)}) : ${formatInt(Math.round(m.kcal * mult))} kcal · ${Math.round(m.p * mult)}P / ${Math.round(m.l * mult)}L / ${Math.round(m.g * mult)}G${phaseNote}`;
}

function renderQuickMealSelect() {
  const sel = document.getElementById("quickMealSelect");
  if (!sel) return;
  const prevVal = sel.value;
  const rot = getActiveMenuRotation(rotationIdx);
  const optLine = (val, text, recipe) => {
    const m = getScaledRecipeMacros(recipe, metaPhase);
    return `<option value="${escapeHtml(val)}">${escapeHtml(text)} (${formatInt(m.kcal)} kcal)</option>`;
  };

  const activeOpts = [
    optLine("rot:bf", `Petit-déj — ${rot.breakfast.name}`, rot.breakfast),
    optLine("rot:a:lunch", `Lot A Déjeuner — ${rot.ordered[0].lunch.title}`, rot.ordered[0].lunch),
    optLine("rot:a:dinner", `Lot A Dîner — ${rot.ordered[0].dinner.title}`, rot.ordered[0].dinner),
    optLine("rot:b:lunch", `Lot B Déjeuner — ${rot.ordered[1].lunch.title}`, rot.ordered[1].lunch),
    optLine("rot:b:dinner", `Lot B Dîner — ${rot.ordered[1].dinner.title}`, rot.ordered[1].dinner),
    optLine("rot:sn", `Collation — ${rot.snack.name}`, rot.snack)
  ].join("");

  const otherOpts = [];
  mainBatches.forEach((b, bi) => {
    if (bi === rot.aIdx || bi === rot.bIdx) return;
    otherOpts.push(optLine(`all:batch:${bi}:lunch`, `Déjeuner — ${b.lunch.title}`, b.lunch));
    otherOpts.push(optLine(`all:batch:${bi}:dinner`, `Dîner — ${b.dinner.title}`, b.dinner));
  });
  breakfastRotations.forEach((r, bi) => {
    if (bi === rot.bfIdx) return;
    otherOpts.push(optLine(`all:bf:${bi}`, `Petit-déj — ${r.name}`, r));
  });
  snackRotations.forEach((r, si) => {
    if (si === rot.snIdx) return;
    otherOpts.push(optLine(`all:sn:${si}`, `Collation — ${r.name}`, r));
  });

  sel.innerHTML =
    `<optgroup label="Rotation active (semaine en cours)">${activeOpts}</optgroup>` +
    `<optgroup label="Autres recettes du plan">${otherOpts.join("")}</optgroup>`;

  if (prevVal && Array.from(sel.options).some(o => o.value === prevVal)) {
    sel.value = prevVal;
  }
  updateQuickMealPreview();
}

document.getElementById("quickMealSelect").addEventListener("change", updateQuickMealPreview);
document.getElementById("quickMealPortions").addEventListener("change", updateQuickMealPreview);
document.getElementById("quickAddMealBtn").addEventListener("click", () => {
  const sel = document.getElementById("quickMealSelect");
  const portEl = document.getElementById("quickMealPortions");
  const resolved = resolveWeeklyMealOption(sel.value);
  const mult = Number(portEl.value);
  if (!resolved || !Number.isFinite(mult) || mult <= 0 || mult > 5) {
    toast("Sélection invalide");
    return;
  }
  const m = getScaledRecipeMacros(resolved.recipe, metaPhase);
  const phase = getActivePhase(metaPhase);
  const portionSuffix = Math.abs(mult - 1) > 0.01 ? ` ×${formatQtyNumber(mult)}` : "";
  const phaseSuffix = phase.id !== "s1_s3" ? ` · ${phase.shortLabel}` : "";
  const dateStr = getSelectedLogDate();
  meals.push({
    id: `ml_${dateStr}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    date: dateStr,
    name: `${resolved.label}${portionSuffix}${phaseSuffix}`,
    kcal: Math.round(m.kcal * mult),
    p: Math.min(500, Math.max(0, Math.round(m.p * mult))),
    l: Math.min(500, Math.max(0, Math.round(m.l * mult))),
    g: Math.min(1500, Math.max(0, Math.round(m.g * mult))),
    source: "plan",
    slot: normalizeMealSlot(resolved.slot)
  });
  const saved = persistState(["meals"]);
  markTabsDirty("dash");
  renderMeals();
  if (saved.ok) toast("Repas du plan ajouté au journal");
});

function syncCalRangePills() {
  const container = document.getElementById("calRangePills");
  if (!container) return;
  container.querySelectorAll("[data-cal-range]").forEach(btn => {
    const isActive = btn.dataset.calRange === calReportRange;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });
}

document.getElementById("calRangePills").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-cal-range]");
  if (!btn) return;
  const next = btn.dataset.calRange;
  if (next !== "7d" && next !== "14d" && next !== "30d" && next !== "all") return;
  calReportRange = next;
  syncCalRangePills();
  renderCalorieReport();
});

function renderCalorieReport() {
  renderCalorieReportView({
    splitWrapEl: document.getElementById("dailySplitWrap"),
    statsEl: document.getElementById("calPeriodStats"),
    legendEl: document.getElementById("calorieChartLegend"),
    svgEl: document.getElementById("calorieChart"),
    readoutEl: document.getElementById("calorieChartReadout"),
    announcerEl: document.getElementById("chartLiveAnnouncer"),
    tableBodyEl: document.getElementById("calorieChartTableBody"),
    meals,
    profile,
    dayType,
    metaPhase,
    selectedDate: getSelectedLogDate(),
    range: calReportRange
  });
}

function buildSlotOptionsHtml(selectedSlot = "") {
  const norm = normalizeMealSlot(selectedSlot);
  return `<option value=""${norm === "" ? " selected" : ""}>Non classé</option>` +
    MEAL_SLOT_ORDER.map(id => `<option value="${id}"${norm === id ? " selected" : ""}>${escapeHtml(MEAL_SLOTS[id].label)}</option>`).join("");
}

function renderMealRowHtml(m) {
  if (editingMealId === m.id) {
    return `<tr class="inline-edit-row" role="row" data-edit-meal-row="${escapeHtml(m.id)}">
      <td role="cell" colspan="4">
        <div class="inline-edit-grid">
          <div class="inline-edit-field wide">
            <label>Nom du repas</label>
            <input type="text" data-meal-field="name" value="${escapeHtml(m.name)}" aria-label="Nom du repas" />
          </div>
          <div class="inline-edit-field">
            <label>Créneau</label>
            <select data-meal-field="slot" aria-label="Créneau repas">${buildSlotOptionsHtml(m.slot)}</select>
          </div>
          <div class="inline-edit-field">
            <label>Kcal</label>
            <input type="number" min="0" max="10000" step="1" data-meal-field="kcal" value="${escapeHtml(Math.round(m.kcal))}" aria-label="Calories" />
          </div>
          <div class="inline-edit-field">
            <label>Prot. (g)</label>
            <input type="number" min="0" max="500" step="0.1" data-meal-field="p" value="${escapeHtml(m.p || 0)}" aria-label="Protéines" />
          </div>
          <div class="inline-edit-field">
            <label>Lip. (g)</label>
            <input type="number" min="0" max="500" step="0.1" data-meal-field="l" value="${escapeHtml(m.l || 0)}" aria-label="Lipides" />
          </div>
          <div class="inline-edit-field">
            <label>Gluc. (g)</label>
            <input type="number" min="0" max="1500" step="0.1" data-meal-field="g" value="${escapeHtml(m.g || 0)}" aria-label="Glucides" />
          </div>
        </div>
        <div class="inline-edit-actions">
          <button class="secondary" type="button" data-cancel-meal="${escapeHtml(m.id)}">Annuler</button>
          <button class="action" type="button" data-save-meal="${escapeHtml(m.id)}">Enregistrer</button>
        </div>
      </td>
    </tr>`;
  }
  const tagCls = m.source === "plan" ? "plan" : "extra";
  const tagLbl = m.source === "plan" ? "Plan" : "Hors repas";
  return `<tr role="row">
    <td role="cell" data-label="Repas"><span>${escapeHtml(m.name)} <span class="meal-tag ${tagCls}">${tagLbl}</span></span></td>
    <td role="cell" data-label="Kcal" class="nums">${formatInt(m.kcal)}</td>
    <td role="cell" data-label="P / L / G" class="nums">${Math.round(m.p || 0)}P / ${Math.round(m.l || 0)}L / ${Math.round(m.g || 0)}G</td>
    <td role="cell" data-label="Action">
      <div class="row-actions">
        <button class="row-btn" type="button" data-edit-meal="${escapeHtml(m.id)}" aria-label="Modifier le repas" title="Modifier">✎</button>
        <button class="row-btn" type="button" data-dup-meal="${escapeHtml(m.id)}" aria-label="Dupliquer le repas" title="Dupliquer">⧉</button>
        <button class="del-btn" type="button" data-del-meal="${escapeHtml(m.id)}" aria-label="Supprimer le repas" title="Supprimer">✕</button>
      </div>
    </td>
  </tr>`;
}

function renderMeals() {
  const calc = computeTargets(profile, metaPhase);
  renderMealsProgressOnly(calc);
  const selYmd = getSelectedLogDate();
  const dayMeals = getMealsForDate(selYmd);
  if (editingMealId && !dayMeals.some(m => m.id === editingMealId)) {
    editingMealId = null;
  }
  if (!dayMeals.length) {
    document.getElementById("mealList").innerHTML =
      `<tr role="row"><td role="cell" colspan="4" class="muted" style="text-align:center;padding:16px;">Aucun repas enregistré pour le ${escapeHtml(selYmd)}.</td></tr>`;
  } else {
    const groups = [...MEAL_SLOT_ORDER, ""];
    const rowsHtml = [];
    groups.forEach(slotKey => {
      const slotMeals = dayMeals.filter(m => normalizeMealSlot(m.slot) === slotKey);
      if (!slotMeals.length) return;
      const slotLabel = slotKey ? MEAL_SLOTS[slotKey].label : "Non classé";
      const subKcal = slotMeals.reduce((s, x) => s + (x.kcal || 0), 0);
      const subP = slotMeals.reduce((s, x) => s + (x.p || 0), 0);
      const subL = slotMeals.reduce((s, x) => s + (x.l || 0), 0);
      const subG = slotMeals.reduce((s, x) => s + (x.g || 0), 0);
      rowsHtml.push(`<tr class="meal-slot-header" role="row" data-slot-group="${escapeHtml(slotKey || "unassigned")}">
        <td role="cell" colspan="4">
          <div class="meal-slot-header-inner">
            <span>${escapeHtml(slotLabel)}</span>
            <span class="nums">${formatInt(subKcal)} kcal · ${Math.round(subP)}P / ${Math.round(subL)}L / ${Math.round(subG)}G</span>
          </div>
        </td>
      </tr>`);
      slotMeals.forEach(m => rowsHtml.push(renderMealRowHtml(m)));
    });
    document.getElementById("mealList").innerHTML = rowsHtml.join("");
  }
  renderCalorieReport();
}

function setLogDate(ymd) {
  if (!isValidCalendarDate(ymd)) return;
  const el = document.getElementById("logDate");
  if (el) el.value = ymd;
  editingMealId = null;
  renderMeals();
}

document.getElementById("logDate").addEventListener("change", () => {
  editingMealId = null;
  renderMeals();
});
document.getElementById("logDatePrevBtn").addEventListener("click", () => {
  setLogDate(addDaysYmd(getSelectedLogDate(), -1));
});
document.getElementById("logDateNextBtn").addEventListener("click", () => {
  setLogDate(addDaysYmd(getSelectedLogDate(), 1));
});
document.getElementById("copyYesterdayBtn").addEventListener("click", () => {
  const targetYmd = getSelectedLogDate();
  const sourceYmd = addDaysYmd(targetYmd, -1);
  const cloned = cloneMealsForDate(meals, sourceYmd, targetYmd);
  if (!cloned.length) {
    toast(`Aucun repas enregistré hier (${sourceYmd})`);
    return;
  }
  meals.push(...cloned);
  editingMealId = null;
  const saved = persistState(["meals"]);
  markTabsDirty("dash");
  renderMeals();
  const clonedIds = new Set(cloned.map(m => m.id));
  toast(`${cloned.length} repas copié${cloned.length > 1 ? "s" : ""} depuis hier${saved.ok ? "" : " (non enregistré)"}`, {
    actionLabel: "Annuler",
    onAction: () => {
      meals = meals.filter(m => !clonedIds.has(m.id));
      const undone = persistState(["meals"]);
      markTabsDirty("dash", "log");
      renderActiveTab(true);
      if (undone.ok) toast("Copie annulée");
    }
  });
});

function saveInlineMealEdit(id, rowEl) {
  if (!rowEl) return;
  const getVal = (field) => {
    const inp = rowEl.querySelector(`[data-meal-field="${field}"]`);
    return inp ? inp.value : "";
  };
  try {
    const nextMeals = updateMealEntry(meals, id, {
      name: clampMealName(getVal("name")),
      slot: getVal("slot"),
      kcal: getVal("kcal"),
      p: getVal("p"),
      l: getVal("l"),
      g: getVal("g")
    });
    meals = nextMeals;
    editingMealId = null;
    const saved = persistState(["meals"]);
    markTabsDirty("dash");
    renderMeals();
    if (saved.ok) toast("Repas mis à jour");
  } catch (err) {
    toast(err.message || "Valeurs invalides");
  }
}

document.getElementById("mealList").addEventListener("click", (e) => {
  const editBtn = e.target.closest("[data-edit-meal]");
  if (editBtn) {
    editingMealId = editBtn.dataset.editMeal;
    renderMeals();
    const firstInput = document.querySelector(`[data-edit-meal-row="${CSS.escape(editingMealId)}"] [data-meal-field="name"]`);
    if (firstInput) firstInput.focus();
    return;
  }
  const cancelBtn = e.target.closest("[data-cancel-meal]");
  if (cancelBtn) {
    editingMealId = null;
    renderMeals();
    return;
  }
  const saveBtn = e.target.closest("[data-save-meal]");
  if (saveBtn) {
    const id = saveBtn.dataset.saveMeal;
    saveInlineMealEdit(id, saveBtn.closest("[data-edit-meal-row]"));
    return;
  }
  const dupBtn = e.target.closest("[data-dup-meal]");
  if (dupBtn) {
    const id = dupBtn.dataset.dupMeal;
    const orig = meals.find(m => m.id === id);
    if (!orig) return;
    const existingIds = new Set(meals.map(m => m.id));
    const copy = cloneMealEntry(orig, getSelectedLogDate(), existingIds, meals.length);
    meals.push(copy);
    const savedDup = persistState(["meals"]);
    markTabsDirty("dash");
    renderMeals();
    if (savedDup.ok) toast("Repas dupliqué");
    return;
  }
  const delBtn = e.target.closest("[data-del-meal]");
  if (!delBtn) return;
  const listEl = document.getElementById("mealList");
  const delButtons = Array.from(listEl.querySelectorAll("[data-del-meal]"));
  const deletedBtnIndex = delButtons.indexOf(delBtn);
  const id = delBtn.dataset.delMeal;
  const idx = meals.findIndex(m => m.id === id);
  if (idx === -1) return;
  const deletedMeal = { ...meals[idx] };
  const deletedIndex = idx;
  if (editingMealId === id) editingMealId = null;
  meals.splice(idx, 1);
  const saved = persistState(["meals"]);
  markTabsDirty("dash");
  renderMeals();
  restoreFocusAfterDelete(listEl, "[data-del-meal]", deletedBtnIndex, "quickMealSelect");
  toast(saved.ok ? "Repas supprimé" : "Repas retiré (non enregistré)", {
    durationMs: 5000,
    actionLabel: "Annuler",
    onAction: () => {
      if (meals.some(m => m.id === deletedMeal.id)) return;
      const insertAt = Math.min(deletedIndex, meals.length);
      meals.splice(insertAt, 0, deletedMeal);
      const restoredSave = persistState(["meals"]);
      markTabsDirty("dash");
      renderMeals();
      if (restoredSave.ok) toast("Repas restauré");
    }
  });
});

document.getElementById("mealList").addEventListener("keydown", (e) => {
  const row = e.target.closest("[data-edit-meal-row]");
  if (!row) return;
  if (e.key === "Escape") {
    e.preventDefault();
    editingMealId = null;
    renderMeals();
  } else if (e.key === "Enter" && e.target.tagName !== "BUTTON") {
    e.preventDefault();
    saveInlineMealEdit(row.dataset.editMealRow, row);
  }
});

document.getElementById("addMealBtn").addEventListener("click", () => {
  const name = clampMealName(document.getElementById("mealName").value);
  const kcalRaw = document.getElementById("mealKcal").value.trim();
  const pRaw = document.getElementById("mealP").value.trim();
  const lRaw = document.getElementById("mealL").value.trim();
  const gRaw = document.getElementById("mealG").value.trim();
  const p = pRaw === "" ? 0 : Number(pRaw);
  const l = lRaw === "" ? 0 : Number(lRaw);
  const g = gRaw === "" ? 0 : Number(gRaw);
  if (!name) {
    toast("Nom d'aliment requis");
    return;
  }
  if (!Number.isFinite(p) || p < 0 || p > 500) {
    toast("Protéines hors bornes (0–500 g)");
    return;
  }
  if (!Number.isFinite(l) || l < 0 || l > 500) {
    toast("Lipides hors bornes (0–500 g)");
    return;
  }
  if (!Number.isFinite(g) || g < 0 || g > 1500) {
    toast("Glucides hors bornes (0–1500 g)");
    return;
  }
  const kcal = (kcalRaw === "" && (p + l + g > 0))
    ? Math.round(p * 4 + l * 9 + g * 4)
    : Number(kcalRaw);
  if (!Number.isFinite(kcal) || kcal <= 0 || kcal > 10000) {
    toast("Calories invalides (1–10 000 kcal, ou renseignez les macros)");
    return;
  }
  const dateStr = getSelectedLogDate();
  const slotEl = document.getElementById("mealSlot");
  const slot = normalizeMealSlot(slotEl ? slotEl.value : "");
  meals.push({
    id: `ml_${dateStr}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    date: dateStr,
    name,
    kcal: Math.round(kcal),
    p,
    l,
    g,
    source: "extra",
    slot
  });
  ["mealName", "mealKcal", "mealP", "mealL", "mealG"].forEach(id => {
    document.getElementById(id).value = "";
  });
  if (slotEl) slotEl.value = "";
  const saved = persistState(["meals"]);
  markTabsDirty("dash");
  renderMeals();
  if (saved.ok) toast("Aliment hors repas ajouté");
});

// ---------------------------------------------------------------------------
// Open Food Facts + Offline Favorites / Recents
// ---------------------------------------------------------------------------
function isSavedFavorite(item) {
  const key = foodIdentityKey(item);
  return Boolean(key && savedFoods.some(s => foodIdentityKey(s) === key && s.favorite));
}

function renderSavedFoods() {
  const wrap = document.getElementById("savedFoodsWrap");
  if (!wrap) return;
  if (!savedFoods.length) {
    wrap.innerHTML = `<p class="muted" style="margin:0;">Aucun favori ou aliment récent enregistré. Les produits ajoutés ou marqués ★ apparaîtront ici hors ligne.</p>`;
    return;
  }
  wrap.innerHTML = `<div class="saved-food-chips">${savedFoods.map(item => {
    const key = foodIdentityKey(item);
    const baseRefUnit = item.units && item.units[0] ? item.units[0].metricUnit : "g";
    const kcalPer100 = `${Math.round(item.kcal100)} kcal/100 ${baseRefUnit}`;
    const starHtml = item.favorite ? `<span aria-hidden="true">★ </span>` : "";
    const ariaLbl = `${item.name} ${kcalPer100}${item.favorite ? " (favori)" : ""} — Charger`;
    return `<span class="saved-food-chip">
      <button class="chip-load" type="button" data-load-saved="${escapeHtml(key)}" aria-label="${escapeHtml(ariaLbl)}" title="${escapeHtml(ariaLbl)}">${starHtml}${escapeHtml(item.name)} <span class="muted nums">${escapeHtml(kcalPer100)}</span></button>
      <button class="chip-del" type="button" data-del-saved="${escapeHtml(key)}" aria-label="Retirer ${escapeHtml(item.name)}">✕</button>
    </span>`;
  }).join("")}</div>`;
}

document.getElementById("savedFoodsWrap").addEventListener("click", (e) => {
  const delBtn = e.target.closest("[data-del-saved]");
  if (delBtn) {
    const wrapEl = document.getElementById("savedFoodsWrap");
    const delButtons = Array.from(wrapEl.querySelectorAll("[data-del-saved]"));
    const deletedIndex = delButtons.indexOf(delBtn);
    savedFoods = removeSavedFood(savedFoods, delBtn.dataset.delSaved);
    persistState(["savedFoods"]);
    renderSavedFoods();
    if (lastFoodResults.length) renderFoodSearchResults();
    restoreFocusAfterDelete(wrapEl, "[data-del-saved]", deletedIndex, "foodSearchQuery");
    return;
  }
  const loadBtn = e.target.closest("[data-load-saved]");
  if (!loadBtn) return;
  const item = savedFoods.find(s => foodIdentityKey(s) === loadBtn.dataset.loadSaved);
  if (!item) return;
  lastFoodResults = [item];
  renderFoodSearchResults();
  document.getElementById("foodSearchStatus").textContent = `Aliment chargé hors ligne : ${item.name}. Ajustez la quantité et l'unité.`;
  const firstQty = document.querySelector('[data-food-qty="0"]');
  if (firstQty) firstQty.focus();
});

function getOffRowCalcText(item, unitObj, qty) {
  const m = computeFoodMacros(item, unitObj, qty);
  const baseRefUnit = item.units[0] ? item.units[0].metricUnit : "g";
  const unitLbl = unitObj ? (unitObj.isMetric ? unitObj.label : unitObj.id === "pack" ? (qty > 1.01 ? "emballages" : "emballage") : (qty > 1.01 ? "portions" : "portion")) : "g";
  const equivTxt = (!unitObj || unitObj.isMetric || !m.equivMetric) ? "" : ` (${m.equivMetric})`;
  return `Pour ${formatQtyNumber(qty)} ${escapeHtml(unitLbl)}${escapeHtml(equivTxt)} : <strong>${formatInt(m.kcal)} kcal</strong> · ${formatQtyNumber(m.prot)}P / ${formatQtyNumber(m.fat)}L / ${formatQtyNumber(m.carb)}G <span class="muted">(${Math.round(item.kcal100)} kcal/100 ${escapeHtml(baseRefUnit)})</span>`;
}

function renderFoodSearchResults() {
  const container = document.getElementById("foodSearchResults");
  if (!lastFoodResults.length) {
    container.innerHTML = "";
    return;
  }
  container.innerHTML = lastFoodResults.map((item, idx) => {
    const defaultUnit = item.units[0];
    const defaultQty = defaultUnit ? defaultUnit.defaultQty : 100;
    const brandTxt = item.brand ? ` — ${escapeHtml(item.brand)}` : "";
    const optsHtml = item.units.map(u => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.label)}</option>`).join("");
    const fav = isSavedFavorite(item);
    return `<div class="off-item" data-off-row="${idx}">
      <div class="off-item-head">
        <div class="off-item-info">
          <div class="off-item-name">${escapeHtml(item.name)}${brandTxt}</div>
          <div class="off-item-meta nums off-item-calc">${getOffRowCalcText(item, defaultUnit, defaultQty)}</div>
        </div>
        <button class="star-btn${fav ? " is-fav" : ""}" type="button" data-fav-food-idx="${idx}" aria-pressed="${String(fav)}" aria-label="${fav ? "Retirer des favoris" : "Ajouter aux favoris hors ligne"}" title="${fav ? "Retirer des favoris" : "Ajouter aux favoris"}">${fav ? "★" : "☆"}</button>
      </div>
      <div class="off-item-controls">
        <input class="off-qty-input" type="number" min="0.1" max="5000" step="any" value="${defaultQty}" aria-label="Quantité" data-food-qty="${idx}" />
        <select class="off-unit-select" aria-label="Unité" data-food-unit="${idx}" data-prev-unit="${escapeHtml(defaultUnit.id)}">${optsHtml}</select>
        <select class="off-slot-select" aria-label="Créneau repas" data-food-slot="${idx}">${buildSlotOptionsHtml("")}</select>
        <button class="action" type="button" data-add-food-idx="${idx}">+ Ajouter (hors repas)</button>
      </div>
    </div>`;
  }).join("");
}

function updateOffRowCalc(idx) {
  const item = lastFoodResults[idx];
  if (!item) return;
  const row = document.querySelector(`[data-off-row="${idx}"]`);
  if (!row) return;
  const qtyInput = row.querySelector(`[data-food-qty="${idx}"]`);
  const unitSelect = row.querySelector(`[data-food-unit="${idx}"]`);
  const calcEl = row.querySelector(".off-item-calc");
  if (!qtyInput || !unitSelect || !calcEl) return;
  const unitObj = item.units.find(u => u.id === unitSelect.value) || item.units[0];
  const rawQty = parseNullableNumber(qtyInput.value);
  const qty = Number.isFinite(rawQty) && rawQty > 0 && rawQty <= 5000 ? rawQty : 0;
  calcEl.innerHTML = qty > 0
    ? getOffRowCalcText(item, unitObj, qty)
    : `<span class="muted">Saisissez une quantité positive (0,1 – 5000).</span>`;
}

async function runFoodSearch(fromScan = false) {
  if (foodSearchInFlight) return;
  const q = document.getElementById("foodSearchQuery").value.trim();
  const statusEl = document.getElementById("foodSearchStatus");
  if (!q) {
    statusEl.textContent = "Saisissez un nom d'aliment ou un code-barres.";
    return;
  }
  foodSearchInFlight = true;
  document.getElementById("foodSearchBtn").disabled = true;
  statusEl.textContent = "Recherche en cours sur Open Food Facts…";
  lastFoodResults = [];
  renderFoodSearchResults();
  try {
    const { items, fromCache, isBarcode } = await searchOpenFoodFacts(q, foodSearchCache);
    lastFoodResults = items;
    renderFoodSearchResults();
    if (fromCache) {
      statusEl.textContent = `${items.length} résultat(s) (cache).`;
    } else {
      statusEl.textContent = items.length
        ? `${items.length} aliment(s) trouvé(s). Choisissez la quantité et l'unité puis cliquez sur + Ajouter.`
        : "Aucun aliment avec calories trouvé. Essayez un autre terme ou utilisez la saisie manuelle ci-dessous.";
    }
    if ((fromScan || isBarcode) && items.length === 1) {
      const firstQty = document.querySelector('[data-food-qty="0"]');
      if (firstQty) firstQty.focus();
    } else if (fromScan) {
      const target = document.getElementById("openScannerBtn") || document.getElementById("foodSearchQuery");
      if (target) target.focus();
    }
  } catch (err) {
    const msg = err && err.name === "AbortError"
      ? "Délai dépassé — vérifiez votre connexion ou utilisez vos favoris / la saisie manuelle."
      : (err && err.isUserMsg ? err.message : "Hors ligne ou erreur réseau — utilisez vos favoris / la saisie manuelle.");
    statusEl.textContent = msg;
    if (fromScan) {
      const target = document.getElementById("openScannerBtn") || document.getElementById("foodSearchQuery");
      if (target) target.focus();
    }
  } finally {
    foodSearchInFlight = false;
    document.getElementById("foodSearchBtn").disabled = false;
  }
}

document.getElementById("foodSearchBtn").addEventListener("click", () => runFoodSearch(false));
document.getElementById("foodSearchQuery").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    runFoodSearch(false);
  }
});

document.getElementById("foodSearchResults").addEventListener("input", (e) => {
  const inp = e.target.closest("[data-food-qty]");
  if (!inp) return;
  updateOffRowCalc(Number(inp.dataset.foodQty));
});

document.getElementById("foodSearchResults").addEventListener("change", (e) => {
  const sel = e.target.closest("[data-food-unit]");
  if (!sel) return;
  const idx = Number(sel.dataset.foodUnit);
  const item = lastFoodResults[idx];
  if (!item) return;
  const qtyInput = document.querySelector(`[data-food-qty="${idx}"]`);
  const prevId = sel.dataset.prevUnit || "";
  const prevUnit = item.units.find(u => u.id === prevId);
  const nextUnit = item.units.find(u => u.id === sel.value) || item.units[0];
  if (qtyInput && nextUnit) {
    const prevQty = parseNullableNumber(qtyInput.value);
    if (nextUnit.id === "portion" || nextUnit.id === "pack") {
      qtyInput.value = "1";
    } else if (nextUnit.id === "cl") {
      qtyInput.value = "25";
    } else if (prevUnit && !prevUnit.isMetric && prevUnit.gramsPerUnit && Number.isFinite(prevQty) && prevQty > 0) {
      qtyInput.value = String(Math.max(1, Math.round(prevQty * prevUnit.gramsPerUnit)));
    } else if (prevUnit && prevUnit.id === "cl" && Number.isFinite(prevQty) && prevQty > 0) {
      qtyInput.value = String(Math.max(1, Math.round(prevQty * 10)));
    } else {
      qtyInput.value = String(nextUnit.defaultQty || 100);
    }
  }
  sel.dataset.prevUnit = nextUnit ? nextUnit.id : "";
  updateOffRowCalc(idx);
});

document.getElementById("foodSearchResults").addEventListener("click", (e) => {
  const favBtn = e.target.closest("[data-fav-food-idx]");
  if (favBtn) {
    const idx = Number(favBtn.dataset.favFoodIdx);
    const item = lastFoodResults[idx];
    if (!item) return;
    savedFoods = toggleFavoriteFood(savedFoods, item);
    const saved = persistState(["savedFoods"]);
    renderSavedFoods();
    const nowFav = isSavedFavorite(item);
    favBtn.classList.toggle("is-fav", nowFav);
    favBtn.setAttribute("aria-pressed", String(nowFav));
    favBtn.setAttribute("aria-label", nowFav ? "Retirer des favoris" : "Ajouter aux favoris hors ligne");
    favBtn.title = nowFav ? "Retirer des favoris" : "Ajouter aux favoris";
    favBtn.textContent = nowFav ? "★" : "☆";
    if (saved.ok) toast(nowFav ? "Ajouté aux favoris hors ligne" : "Retiré des favoris");
    return;
  }

  const btn = e.target.closest("[data-add-food-idx]");
  if (!btn) return;
  const idx = Number(btn.dataset.addFoodIdx);
  const item = lastFoodResults[idx];
  if (!item) return;
  const qtyInput = document.querySelector(`[data-food-qty="${idx}"]`);
  const unitSelect = document.querySelector(`[data-food-unit="${idx}"]`);
  const unitObj = item.units.find(u => u.id === (unitSelect ? unitSelect.value : "")) || item.units[0];
  const rawQty = qtyInput ? parseNullableNumber(qtyInput.value) : NaN;
  if (!Number.isFinite(rawQty) || rawQty <= 0 || rawQty > 5000) {
    toast("Quantité invalide (0,1 – 5000)");
    return;
  }
  const m = computeFoodMacros(item, unitObj, rawQty);
  if (m.kcal <= 0 || m.kcal > 10000) {
    toast("Calories calculées hors bornes");
    return;
  }
  const unitTxt = unitObj.isMetric
    ? `${formatQtyNumber(rawQty)} ${unitObj.id}`
    : `${formatQtyNumber(rawQty)} ${unitObj.id === "pack" ? (rawQty > 1.01 ? "emballages" : "emballage") : (rawQty > 1.01 ? "portions" : "portion")}${m.equivMetric ? " · " + m.equivMetric : ""}`;
  const dateStr = getSelectedLogDate();
  const slotSelect = document.querySelector(`[data-food-slot="${idx}"]`);
  const slot = normalizeMealSlot(slotSelect ? slotSelect.value : "");
  meals.push({
    id: `ml_${dateStr}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    date: dateStr,
    name: clampMealName(item.name, ` (${unitTxt})`),
    kcal: m.kcal,
    p: Math.min(500, Math.max(0, Math.round(m.prot))),
    l: Math.min(500, Math.max(0, Math.round(m.fat))),
    g: Math.min(1500, Math.max(0, Math.round(m.carb))),
    source: "extra",
    slot
  });
  savedFoods = upsertSavedFood(savedFoods, item);
  const saved = persistState(["meals", "savedFoods"]);
  markTabsDirty("dash");
  renderSavedFoods();
  renderMeals();
  if (saved.ok) toast("Aliment hors repas ajouté");
});

// ---------------------------------------------------------------------------
// Measures & Multi-Curve Chart
// ---------------------------------------------------------------------------
function fmtSignedDelta(delta, unit) {
  const rounded = Number(delta.toFixed(1));
  if (Math.abs(rounded) < 0.05) return `±0,0 ${unit}`;
  return `${rounded > 0 ? "+" : ""}${formatDec(rounded, 1)} ${unit}`;
}

function renderMeasureSummary() {
  const gridEl = document.getElementById("measureSummaryGrid");
  if (!gridEl) return;
  const chrono = getMeasuresChronological();
  const hasProfWeight = typeof profile.weightKg === "number" && profile.weightKg > 0;
  const hasTargetWeight = typeof profile.targetWeightKg === "number" && profile.targetWeightKg > 0;
  const profFat = typeof profile.bodyFatPct === "number" && profile.bodyFatPct > 0 ? profile.bodyFatPct : null;
  const profMuscle = getProfileMusclePct(profile);
  const profLean = getProfileLeanKg(profile);

  const trendSummary = computeWeightTrendSummary(chrono);
  const lastW = chrono.length ? chrono[chrono.length - 1].weight : (hasProfWeight ? profile.weightKg : null);
  const displayWeight = trendSummary ? trendSummary.latestTrendWeight : lastW;
  const weightLabel = trendSummary ? "Poids (tendance)" : "Poids";
  let wSub = "aucune donnée";
  if (trendSummary) {
    const parts = [`Brut ${formatDec(trendSummary.latestRawWeight, 1)} kg`];
    if (trendSummary.weeklyRateKg !== null) {
      parts.push(`${fmtSignedDelta(trendSummary.weeklyRateKg, "kg/sem")}`);
    } else if (chrono.length >= 2) {
      parts.push(`${fmtSignedDelta(lastW - chrono[0].weight, "kg")} vs début`);
    } else if (hasProfWeight) {
      parts.push(`${fmtSignedDelta(lastW - profile.weightKg, "kg")} vs profil`);
    }
    if (hasTargetWeight) {
      const rem = trendSummary.latestTrendWeight - profile.targetWeightKg;
      parts.push(rem > 0.05 ? `reste ${formatDec(rem, 1)} kg` : "objectif atteint");
    }
    wSub = parts.join(" · ");
  } else if (hasProfWeight) {
    wSub = hasTargetWeight ? `Réf. profil · cible ${formatDec(profile.targetWeightKg, 1)} kg` : "Réf. profil";
  }

  const musRows = chrono.filter(m => m.muscle > 0);
  const lastMus = musRows.length ? musRows[musRows.length - 1] : null;
  const musVal = lastMus ? lastMus.muscle : profMuscle;
  const musWeightRef = lastMus ? lastMus.weight : (hasProfWeight ? profile.weightKg : null);
  let musSub = "renseignez % muscle";
  if (lastMus) {
    const parts = [];
    if (musWeightRef) parts.push(`≈ ${formatDec((musWeightRef * lastMus.muscle) / 100, 1)} kg`);
    if (musRows.length >= 2) parts.push(`${fmtSignedDelta(lastMus.muscle - musRows[0].muscle, "pt")}`);
    else if (profMuscle !== null) parts.push(`${fmtSignedDelta(lastMus.muscle - profMuscle, "pt")} vs profil`);
    musSub = parts.join(" · ");
  } else if (profMuscle !== null) {
    musSub = musWeightRef ? `Réf. profil · ≈ ${formatDec((musWeightRef * profMuscle) / 100, 1)} kg` : "Réf. profil";
  }

  const fatRows = chrono.filter(m => m.fat > 0);
  const lastFat = fatRows.length ? fatRows[fatRows.length - 1] : null;
  const fatVal = lastFat ? lastFat.fat : profFat;
  let fatSub = "optionnel";
  if (lastFat) {
    if (fatRows.length >= 2) fatSub = `${fmtSignedDelta(lastFat.fat - fatRows[0].fat, "pt")} vs début`;
    else if (profFat !== null) fatSub = `${fmtSignedDelta(lastFat.fat - profFat, "pt")} vs profil`;
    else fatSub = "dernière pesée";
  } else if (profFat !== null) {
    fatSub = "Réf. profil";
  }

  const leanRows = chrono.map(m => ({ val: getMeasureLeanKg(m) })).filter(x => x.val > 0);
  const lastLean = leanRows.length ? leanRows[leanRows.length - 1].val : profLean;
  let leanSub = "auto si MG % saisie";
  if (leanRows.length) {
    if (leanRows.length >= 2) leanSub = `${fmtSignedDelta(lastLean - leanRows[0].val, "kg")} vs début`;
    else if (profLean !== null) leanSub = `${fmtSignedDelta(lastLean - profLean, "kg")} vs profil`;
    else leanSub = "dernière pesée";
  } else if (profLean !== null) {
    leanSub = "Réf. profil";
  }

  gridEl.innerHTML = `
    <div class="stat-box">
      <div class="muted">${escapeHtml(weightLabel)}</div>
      <div class="kpi-sm nums" style="color:var(--accent)">${displayWeight !== null ? formatDec(displayWeight, 1) + " kg" : "—"}</div>
      <div class="muted nums">${escapeHtml(wSub)}</div>
    </div>
    <div class="stat-box">
      <div class="muted">Masse musculaire</div>
      <div class="kpi-sm nums" style="color:var(--protein)">${musVal !== null ? formatDec(musVal, 1) + " %" : "—"}</div>
      <div class="muted nums">${escapeHtml(musSub)}</div>
    </div>
    <div class="stat-box">
      <div class="muted">Masse grasse</div>
      <div class="kpi-sm nums" style="color:var(--fat)">${fatVal !== null ? formatDec(fatVal, 1) + " %" : "—"}</div>
      <div class="muted nums">${escapeHtml(fatSub)}</div>
    </div>
    <div class="stat-box">
      <div class="muted">Masse maigre</div>
      <div class="kpi-sm nums" style="color:var(--carb)">${lastLean !== null ? formatDec(lastLean, 1) + " kg" : "—"}</div>
      <div class="muted nums">${escapeHtml(leanSub)}</div>
    </div>
  `;
}

function renderMeasureRowHtml(m) {
  if (editingMeasureId === m.id) {
    return `<tr class="inline-edit-row" role="row" data-edit-measure-row="${escapeHtml(m.id)}">
      <td role="cell" colspan="7">
        <div class="inline-edit-grid">
          <div class="inline-edit-field">
            <label>Date</label>
            <input type="date" data-measure-field="date" value="${escapeHtml(m.date)}" aria-label="Date de la pesée" />
          </div>
          <div class="inline-edit-field">
            <label>Poids (kg)</label>
            <input type="number" step="0.1" min="30" max="300" data-measure-field="weight" value="${escapeHtml(m.weight)}" aria-label="Poids en kg" />
          </div>
          <div class="inline-edit-field">
            <label>MG (%)</label>
            <input type="number" step="0.1" min="0" max="70" data-measure-field="fat" value="${m.fat ? escapeHtml(m.fat) : ""}" placeholder="0" aria-label="Masse grasse en pourcentage" />
          </div>
          <div class="inline-edit-field">
            <label>Muscle (%)</label>
            <input type="number" step="0.1" min="0" max="95" data-measure-field="muscle" value="${m.muscle ? escapeHtml(m.muscle) : ""}" placeholder="0" aria-label="Masse musculaire en pourcentage" />
          </div>
          <div class="inline-edit-field">
            <label>Maigre (kg)</label>
            <input type="number" step="0.1" min="0" max="200" data-measure-field="lean" value="${m.lean ? escapeHtml(m.lean) : ""}" placeholder="Auto" aria-label="Masse maigre en kg" />
          </div>
          <div class="inline-edit-field">
            <label>Eau (%)</label>
            <input type="number" step="0.1" min="0" max="85" data-measure-field="water" value="${m.water ? escapeHtml(m.water) : ""}" placeholder="0" aria-label="Eau en pourcentage" />
          </div>
        </div>
        <div class="inline-edit-actions">
          <button class="secondary" type="button" data-cancel-measure="${escapeHtml(m.id)}">Annuler</button>
          <button class="action" type="button" data-save-measure="${escapeHtml(m.id)}">Enregistrer</button>
        </div>
      </td>
    </tr>`;
  }
  const leanVal = getMeasureLeanKg(m);
  const lean = leanVal > 0 ? `${formatDec(leanVal, 1)} kg` : "—";
  const metricCell = (label, txt) => `<td role="cell" data-label="${label}" class="nums metric${txt === "—" ? " is-empty" : ""}">${txt}</td>`;
  return `<tr role="row">
    <td role="cell" data-label="Date" class="nums">${escapeHtml(m.date)}</td>
    <td role="cell" data-label="Poids" class="nums"><strong>${formatDec(m.weight, 1)} kg</strong></td>
    ${metricCell("MG", m.fat ? formatDec(m.fat, 1) + " %" : "—")}
    ${metricCell("Muscle", m.muscle ? formatDec(m.muscle, 1) + " %" : "—")}
    ${metricCell("Maigre", lean)}
    ${metricCell("Eau", m.water ? formatDec(m.water, 1) + " %" : "—")}
    <td role="cell" data-label="Action">
      <div class="row-actions">
        <button class="row-btn" type="button" data-edit-measure="${escapeHtml(m.id)}" aria-label="Modifier la mesure" title="Modifier">✎</button>
        <button class="del-btn" type="button" data-del-measure="${escapeHtml(m.id)}" aria-label="Supprimer la mesure" title="Supprimer">✕</button>
      </div>
    </td>
  </tr>`;
}

const MEASURES_PREVIEW = 14;
let showAllMeasures = false;

function renderMeasuresTable() {
  renderMeasureSummary();
  const sorted = getMeasuresChronological().slice().reverse();
  if (editingMeasureId && !sorted.some(m => m.id === editingMeasureId)) {
    editingMeasureId = null;
  }
  if (!sorted.length) {
    document.getElementById("measureTable").innerHTML =
      `<tr role="row"><td role="cell" colspan="7" class="muted" style="text-align:center;padding:18px;">Aucune pesée enregistrée. Ajoutez votre première mesure ci-dessus.</td></tr>`;
  } else {
    document.getElementById("measureTable").innerHTML = (showAllMeasures ? sorted : sorted.slice(0, MEASURES_PREVIEW)).map(renderMeasureRowHtml).join("");
  }
  const moreBtn = document.getElementById("moreMeasuresBtn");
  moreBtn.classList.toggle("hidden", showAllMeasures || sorted.length <= MEASURES_PREVIEW);
  moreBtn.textContent = `Voir les ${sorted.length} pesées`;
}

document.getElementById("moreMeasuresBtn").addEventListener("click", () => {
  showAllMeasures = true;
  renderMeasuresTable();
  document.querySelectorAll("#measureTable [data-edit-measure]")[MEASURES_PREVIEW]?.focus();
});

function renderChart() {
  renderWeightChart({
    svgEl: document.getElementById("weightChart"),
    legendEl: document.getElementById("chartLegend"),
    readoutEl: document.getElementById("weightChartReadout"),
    announcerEl: document.getElementById("chartLiveAnnouncer"),
    summaryEl: document.getElementById("weightChartSummary"),
    measures: getMeasuresChronological(),
    measuresSorted: true,
    profile,
    selectedMetrics,
    range: weightChartRange
  });
}

function syncWeightRangePills() {
  const container = document.getElementById("weightRangePills");
  if (!container) return;
  container.querySelectorAll("[data-weight-range]").forEach(btn => {
    const isActive = btn.dataset.weightRange === weightChartRange;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });
}

document.getElementById("weightRangePills").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-weight-range]");
  if (!btn) return;
  const next = btn.dataset.weightRange;
  if (next !== "7d" && next !== "14d" && next !== "30d" && next !== "all") return;
  weightChartRange = next;
  syncWeightRangePills();
  renderChart();
});

function syncChartMetricPills() {
  document.querySelectorAll("#chartMetricPills .pill").forEach(x => {
    const isActive = selectedMetrics.has(x.dataset.metric);
    x.classList.toggle("active", isActive);
    x.setAttribute("aria-pressed", String(isActive));
  });
}

document.querySelectorAll("#chartMetricPills .pill").forEach(p => {
  p.addEventListener("click", () => {
    const metric = p.dataset.metric;
    if (!CHART_METRICS[metric]) return;
    if (selectedMetrics.has(metric)) {
      if (selectedMetrics.size === 1) {
        toast("Au moins une courbe doit rester affichée");
        return;
      }
      selectedMetrics.delete(metric);
    } else {
      selectedMetrics.add(metric);
    }
    syncChartMetricPills();
    renderChart();
  });
});

function saveInlineMeasureEdit(id, rowEl) {
  if (!rowEl) return;
  const getVal = (field) => {
    const inp = rowEl.querySelector(`[data-measure-field="${field}"]`);
    return inp ? inp.value : "";
  };
  try {
    const nextMeasures = updateMeasureEntry(measures, id, {
      date: getVal("date"),
      weight: getVal("weight"),
      fat: getVal("fat"),
      muscle: getVal("muscle"),
      lean: getVal("lean"),
      water: getVal("water")
    });
    measures = nextMeasures;
    invalidateMeasuresCache();
    editingMeasureId = null;
    const saved = persistState(["measures"]);
    renderMeasuresTable();
    renderChart();
    markTabsDirty("dash", "meta");
    renderShellAndBanners();
    if (saved.ok) toast("Mesure mise à jour");
  } catch (err) {
    toast(err.message || "Valeurs invalides");
  }
}

document.getElementById("measureTable").addEventListener("click", (e) => {
  const editBtn = e.target.closest("[data-edit-measure]");
  if (editBtn) {
    editingMeasureId = editBtn.dataset.editMeasure;
    renderMeasuresTable();
    const firstInput = document.querySelector(`[data-edit-measure-row="${CSS.escape(editingMeasureId)}"] [data-measure-field="weight"]`);
    if (firstInput) firstInput.focus();
    return;
  }
  const cancelBtn = e.target.closest("[data-cancel-measure]");
  if (cancelBtn) {
    editingMeasureId = null;
    renderMeasuresTable();
    return;
  }
  const saveBtn = e.target.closest("[data-save-measure]");
  if (saveBtn) {
    const id = saveBtn.dataset.saveMeasure;
    saveInlineMeasureEdit(id, saveBtn.closest("[data-edit-measure-row]"));
    return;
  }
  const delBtn = e.target.closest("[data-del-measure]");
  if (!delBtn) return;
  const tableEl = document.getElementById("measureTable");
  const delButtons = Array.from(tableEl.querySelectorAll("[data-del-measure]"));
  const deletedBtnIndex = delButtons.indexOf(delBtn);
  const id = delBtn.dataset.delMeasure;
  const idx = measures.findIndex(m => m.id === id);
  if (idx === -1) return;
  const deletedMeasure = { ...measures[idx] };
  const deletedIndex = idx;
  if (editingMeasureId === id) editingMeasureId = null;
  measures.splice(idx, 1);
  invalidateMeasuresCache();
  const saved = persistState(["measures"]);
  renderMeasuresTable();
  renderChart();
  markTabsDirty("dash", "meta");
  renderShellAndBanners();
  restoreFocusAfterDelete(tableEl, "[data-del-measure]", deletedBtnIndex, "mWeight");
  toast(saved.ok ? "Mesure supprimée" : "Mesure retirée (non enregistrée)", {
    durationMs: 5000,
    actionLabel: "Annuler",
    onAction: () => {
      if (measures.some(m => m.id === deletedMeasure.id)) return;
      const insertAt = Math.min(deletedIndex, measures.length);
      measures.splice(insertAt, 0, deletedMeasure);
      invalidateMeasuresCache();
      const restoredSave = persistState(["measures"]);
      renderMeasuresTable();
      renderChart();
      markTabsDirty("dash", "meta");
      renderShellAndBanners();
      if (restoredSave.ok) toast("Mesure restaurée");
    }
  });
});

document.getElementById("measureTable").addEventListener("keydown", (e) => {
  const row = e.target.closest("[data-edit-measure-row]");
  if (!row) return;
  if (e.key === "Escape") {
    e.preventDefault();
    editingMeasureId = null;
    renderMeasuresTable();
  } else if (e.key === "Enter" && e.target.tagName !== "BUTTON") {
    e.preventDefault();
    saveInlineMeasureEdit(row.dataset.editMeasureRow, row);
  }
});

document.getElementById("mDate").value = getTodayYmd();
document.getElementById("addMeasureBtn").addEventListener("click", () => {
  const date = document.getElementById("mDate").value || getTodayYmd();
  try {
    const entry = validateMeasureEntry({
      date,
      weight: document.getElementById("mWeight").value,
      fat: document.getElementById("mFat").value,
      muscle: document.getElementById("mMuscle").value,
      lean: document.getElementById("mLean").value,
      water: document.getElementById("mWater").value
    }, measures.length);
    measures.push(entry);
    invalidateMeasuresCache();
    ["mWeight", "mFat", "mMuscle", "mLean", "mWater"].forEach(id => { document.getElementById(id).value = ""; });
    const saved = persistState(["measures"]);
    renderMeasuresTable();
    renderChart();
    markTabsDirty("dash", "meta");
    renderShellAndBanners();
    if (saved.ok) toast("Mesure enregistrée");
  } catch (err) {
    toast(err.message);
  }
});

// ---------------------------------------------------------------------------
// Backup, Restore & Optional Encrypted GitHub Gist Sync
// ---------------------------------------------------------------------------
function applyBackupObject(obj) {
  const valid = validateBackupObject(obj, profile, "avg");
  const hasExistingData = !isDemoMode && (profile.configured || meals.length > 0 || measures.length > 0);
  if (hasExistingData && !confirm("Remplacer les données locales actuelles par cette sauvegarde ?")) {
    document.getElementById("backupStatus").textContent = "Restauration annulée.";
    return false;
  }
  profile = valid.profile;
  // A Training / Off choice only holds for the day the backup was made
  dayType = getTodayYmd(new Date(valid.exportedAt)) === getTodayYmd() ? valid.dayType : "avg";
  metaPhase = valid.metaPhase;
  phaseStartedAt = valid.phaseStartedAt || "";
  rotationIdx = valid.rotationIdx;
  meals = valid.meals;
  measures = valid.measures;
  invalidateMeasuresCache();
  checkedSteps = valid.checkedSteps;
  setBatchSelection(valid.batchSelection);
  savedFoods = valid.savedFoods;
  lastBackupIso = valid.exportedAt;
  isDemoMode = false;
  userInteractedOnStartup = true;
  backupReminderSnoozed = false;
  profileFormDirty = false;
  safeStorageRemove(STORAGE_KEYS.backupRemindDismissedAt);
  safeStorageRemove(STORAGE_KEYS.phaseSuggestDismissed);
  clearQuarantinedKeys({ removeCorruptValues: false });
  const persistRes = persistState();
  if (persistRes && persistRes.idbStatus === "pending") {
    flushPendingIdbSync();
  }
  closeWelcomeModal(true);
  markAllTabsDirty();
  renderActiveTab(true);
  if (persistRes && !persistRes.ok) {
    document.getElementById("backupStatus").textContent =
      `Restauré en mémoire (${meals.length} repas, ${measures.length} mesure${measures.length > 1 ? "s" : ""}), mais le stockage local est plein (${persistRes.failedKeys.length} clé${persistRes.failedKeys.length > 1 ? "s" : ""} non enregistrée${persistRes.failedKeys.length > 1 ? "s" : ""}).`;
    toast("Stockage local saturé : certaines données n'ont pas pu être enregistrées");
  } else {
    document.getElementById("backupStatus").textContent = `Restauré (${meals.length} repas, ${measures.length} mesure${measures.length > 1 ? "s" : ""}).`;
    toast("Sauvegarde validée et restaurée");
  }
  return true;
}

function recordExportTimestamp() {
  lastBackupIso = new Date().toISOString();
  safeStorageRemove(STORAGE_KEYS.backupRemindDismissedAt);
  backupReminderSnoozed = false;
  persistState(["lastBackupIso"]);
  markTabsDirty("dash", "backup");
  renderActiveTab(true);
}

function downloadJson(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportBackupFile() {
  const filename = "suivi_poids_" + getTodayYmd() + ".json";
  downloadJson(buildBackupObject(getStateSnapshot()), filename);
  recordExportTimestamp();
  document.getElementById("backupStatus").textContent = "Sauvegarde téléchargée (" + filename + ").";
  toast("Sauvegarde .json téléchargée");
}

function exportQuarantinedRawFile() {
  const payload = buildQuarantineExportObject();
  if (!payload.entries.length) {
    toast("Aucune donnée en quarantaine à exporter");
    return;
  }
  downloadJson(payload, "suivi_poids_quarantaine_" + getTodayYmd() + ".json");
  toast("Données brutes exportées (.json)");
}

document.getElementById("exportBackupBtn").addEventListener("click", exportBackupFile);
document.getElementById("storageErrorExportBtn").addEventListener("click", exportBackupFile);
document.getElementById("quarantineExportRawBtn").addEventListener("click", exportQuarantinedRawFile);
document.getElementById("quarantineRestoreIdbBtn").addEventListener("click", async () => {
  const res = await restoreFromIdbMirror();
  if (!res.ok) {
    toast(res.reason === "empty"
      ? "Aucune copie de secours trouvée dans le miroir local"
      : "Impossible de lire le miroir local");
    return;
  }
  userInteractedOnStartup = true;
  storageHealth.localFailed = !res.writeOk;
  storageHealth.failedKeys = res.failedKeys || [];
  storageHealth.idbFailed = false;
  reloadFromStorage(false);
  renderStorageHealthBanners();
  if (res.writeOk) {
    toast("Données restaurées depuis le miroir local");
  }
});
document.getElementById("quarantineClearBtn").addEventListener("click", async () => {
  const copy = await readSafetyCopy();
  const names = formatStorageKeyLabels(getQuarantinedEntries().map(entry => entry.key));
  if (!confirm(copy
    ? `Effacer les données endommagées (${names}) ? Une copie saine existe (${copy.data.meals.length} repas, ${copy.data.measures.length} pesées) : « Restaurer (miroir local) » la récupère tout de suite. Si vous continuez, elle restera disponible dans l'onglet Sauvegarde.`
    : `Effacer les données endommagées (${names}) ? Aucune copie saine n'a été trouvée : exportez d'abord les données brutes si vous voulez les garder.`)) return;
  if (copy && !(await archiveIdbMirror())) {
    toast("Copie saine impossible à mettre de côté : remise à zéro annulée");
    return;
  }
  clearQuarantinedKeys({ removeCorruptValues: true });
  userInteractedOnStartup = true;
  const saved = persistState();
  if (saved && saved.idbStatus === "pending") {
    flushPendingIdbSync();
  }
  renderStorageHealthBanners();
  markAllTabsDirty();
  renderActiveTab(true);
  if (saved.ok) toast("Clés corrompues effacées, sauvegarde réactivée");
});
document.getElementById("restoreBeforeResetBtn").addEventListener("click", async () => {
  const copy = await readSafetyCopy("beforeReset");
  if (!copy || !applyBackupObject(copy)) return;
  lastBackupIso = copy.exportedAt; // this copy never left the device, so it is not a new backup
  persistState(["lastBackupIso"]);
  renderActiveTab(true);
});
document.getElementById("exportRejectedBtn").addEventListener("click", () => {
  downloadJson(getRejectedEntries(), "suivi_poids_entrees_illisibles_" + getTodayYmd() + ".json");
});
document.getElementById("triggerImportBtn").addEventListener("click", () => {
  document.getElementById("importFileInput").click();
});
document.getElementById("copyBackupBtn").addEventListener("click", async () => {
  const copied = await copyText(JSON.stringify(buildBackupObject(getStateSnapshot()), null, 2), "Sauvegarde JSON copiée");
  if (copied) recordExportTimestamp();
});

document.getElementById("importFileInput").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > MAX_BACKUP_BYTES) {
    document.getElementById("backupStatus").textContent = "Schéma rejeté : fichier de sauvegarde trop volumineux (max 2 Mo).";
    toast("Fichier trop volumineux (max 2 Mo)");
    e.target.value = "";
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const text = String(reader.result || "");
      if (getUtf8ByteLength(text) > MAX_BACKUP_BYTES) {
        throw new Error("fichier de sauvegarde trop volumineux (max 2 Mo).");
      }
      applyBackupObject(JSON.parse(text));
    } catch (err) {
      document.getElementById("backupStatus").textContent = "Schéma rejeté : " + err.message;
      toast("Fichier invalide");
    } finally {
      e.target.value = "";
    }
  };
  reader.onerror = () => {
    document.getElementById("backupStatus").textContent = "Impossible de lire le fichier sélectionné.";
    toast("Erreur de lecture du fichier");
    e.target.value = "";
  };
  reader.readAsText(file);
});

document.getElementById("restorePasteBtn").addEventListener("click", () => {
  const raw = document.getElementById("pasteBackupBox").value.trim();
  if (!raw) {
    document.getElementById("backupStatus").textContent = "Collez d'abord le contenu JSON de votre sauvegarde.";
    toast("Champ JSON vide");
    return;
  }
  if (getUtf8ByteLength(raw) > MAX_BACKUP_BYTES) {
    document.getElementById("backupStatus").textContent = "Schéma rejeté : contenu JSON trop volumineux (max 2 Mo).";
    toast("JSON trop volumineux (max 2 Mo)");
    return;
  }
  try {
    const applied = applyBackupObject(JSON.parse(raw));
    if (applied) document.getElementById("pasteBackupBox").value = "";
  } catch (err) {
    document.getElementById("backupStatus").textContent = "Schéma rejeté : " + err.message;
    toast("JSON invalide");
  }
});

// Optional encrypted Gist sync (client-side PBKDF2 + AES-GCM; token never in backups)
function persistGistPrefs(token, gistId) {
  if (gistId) safeStorageSet(STORAGE_KEYS.gistId, gistId);
  else safeStorageRemove(STORAGE_KEYS.gistId);
  if (document.getElementById("gistRememberToken").checked && token) {
    safeStorageSet(STORAGE_KEYS.gistToken, token);
  } else {
    safeStorageRemove(STORAGE_KEYS.gistToken);
  }
}

document.getElementById("gistRememberToken").addEventListener("change", () => {
  if (!document.getElementById("gistRememberToken").checked) {
    safeStorageRemove(STORAGE_KEYS.gistToken);
  }
});

document.getElementById("gistPushBtn").addEventListener("click", async () => {
  const statusEl = document.getElementById("gistSyncStatus");
  if (isDemoMode) {
    statusEl.textContent = "Impossible d'envoyer des données fictives vers votre Gist privé. Effacez d'abord la démo.";
    toast("Envoi bloqué en mode démo");
    return;
  }
  const token = document.getElementById("gistToken").value.trim();
  const gistId = document.getElementById("gistId").value.trim();
  const passphrase = document.getElementById("gistPassphrase").value;
  statusEl.textContent = "Chiffrement et envoi vers GitHub Gist…";
  document.getElementById("gistPushBtn").disabled = true;
  document.getElementById("gistPullBtn").disabled = true;
  try {
    const res = await pushEncryptedGist({
      token,
      gistId,
      passphrase,
      backupObj: buildBackupObject(getStateSnapshot())
    });
    document.getElementById("gistId").value = res.gistId;
    persistGistPrefs(token, res.gistId);
    recordExportTimestamp();
    statusEl.textContent = `Sauvegarde chiffrée envoyée (ID Gist : ${res.gistId}). Conservez votre mot de passe.`;
    toast("Sync Gist chiffrée réussie");
  } catch (err) {
    statusEl.textContent = err && err.message ? err.message : "Erreur réseau pendant l'envoi.";
    toast("Échec de la sync Gist");
  } finally {
    document.getElementById("gistPushBtn").disabled = false;
    document.getElementById("gistPullBtn").disabled = false;
  }
});

document.getElementById("gistPullBtn").addEventListener("click", async () => {
  const statusEl = document.getElementById("gistSyncStatus");
  const token = document.getElementById("gistToken").value.trim();
  const gistId = document.getElementById("gistId").value.trim();
  const passphrase = document.getElementById("gistPassphrase").value;
  statusEl.textContent = "Téléchargement et déchiffrement…";
  document.getElementById("gistPushBtn").disabled = true;
  document.getElementById("gistPullBtn").disabled = true;
  try {
    const obj = await pullEncryptedGist({ token, gistId, passphrase });
    persistGistPrefs(token, gistId);
    const applied = applyBackupObject(obj);
    statusEl.textContent = applied
      ? "Sauvegarde chiffrée récupérée et restaurée."
      : "Restauration annulée.";
  } catch (err) {
    statusEl.textContent = err && err.message ? err.message : "Erreur réseau pendant la récupération.";
    toast("Échec de la récupération");
  } finally {
    document.getElementById("gistPushBtn").disabled = false;
    document.getElementById("gistPullBtn").disabled = false;
  }
});

document.getElementById("wipeDataBtn").addEventListener("click", async () => {
  if (!confirm("Effacer toutes les données locales ?")) return;
  getAllWipeKeys().forEach(safeStorageRemove);
  clearAllQuarantineStorageKeys();
  resetQuarantineState();
  storageHealth.localFailed = false;
  storageHealth.failedKeys = [];
  storageHealth.idbFailed = false;
  await clearIdbMirror();
  applyTheme(getSystemTheme());
  profile = { ...DEFAULT_PROFILE };
  dayType = "avg";
  metaPhase = "s1_s3";
  phaseStartedAt = "";
  rotationIdx = 0;
  meals = [];
  measures = [];
  invalidateMeasuresCache();
  checkedSteps = {};
  setBatchSelection(null);
  savedFoods = [];
  lastBackupIso = "";
  isDemoMode = false;
  backupReminderSnoozed = false;
  profileFormDirty = false;
  safeStorageRemove(STORAGE_KEYS.phaseSuggestDismissed);
  const gistTokenEl = document.getElementById("gistToken");
  const gistIdEl = document.getElementById("gistId");
  const gistPassEl = document.getElementById("gistPassphrase");
  const gistRemEl = document.getElementById("gistRememberToken");
  if (gistTokenEl) gistTokenEl.value = "";
  if (gistIdEl) gistIdEl.value = "";
  if (gistPassEl) gistPassEl.value = "";
  if (gistRemEl) gistRemEl.checked = false;
  markAllTabsDirty();
  renderActiveTab(true);
  renderStorageHealthBanners();
  document.getElementById("backupStatus").textContent = "Toutes les données locales ont été effacées.";
  toast("Données réinitialisées");
});

// ---------------------------------------------------------------------------
// Cross-tab Sync & Startup
// ---------------------------------------------------------------------------
function reloadFromStorage(fromStorageEvent = false) {
  applyTheme(getSavedOrSystemTheme());
  profile = loadInitialProfile();
  dayType = loadInitialDayType();
  metaPhase = loadInitialMetaPhase();
  phaseStartedAt = loadInitialPhaseStartedAt();
  rotationIdx = loadInitialRotationIdx();
  meals = loadInitialMeals();
  measures = loadInitialMeasures();
  invalidateMeasuresCache();
  checkedSteps = loadInitialSteps();
  setBatchSelection(loadInitialBatchSelection());
  savedFoods = loadInitialSavedFoods();
  lastBackupIso = loadLastBackupIso();
  isDemoMode = loadDemoModeFlag();
  markAllTabsDirty();
  renderActiveTab(true);
  renderStorageHealthBanners();
  if (profile.configured || meals.length > 0 || measures.length > 0) {
    closeWelcomeModal(true);
  } else if (fromStorageEvent && !isDemoMode && !hasQuarantinedKeys()) {
    const gistPassEl = document.getElementById("gistPassphrase");
    if (gistPassEl && !safeStorageGet(STORAGE_KEYS.gistToken)) gistPassEl.value = "";
    openWelcomeModal();
  }
}

window.addEventListener("storage", (e) => {
  if (e.key === null || SYNC_STORAGE_KEYS.has(e.key)) {
    if (storageSyncTimer) clearTimeout(storageSyncTimer);
    storageSyncTimer = setTimeout(() => {
      storageSyncTimer = null;
      reloadFromStorage(true);
    }, 40);
  }
});

function registerServiceWorker() {
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

async function initAppState() {
  const logDateEl = document.getElementById("logDate");
  if (logDateEl && !logDateEl.value) logDateEl.value = lastKnownTodayYmd;
  activeTab = "dash";
  const rejectedBefore = getRejectedEntries().length;
  reloadFromStorage(false);
  switchTab("dash", false);
  requestPersistentStorage();
  registerServiceWorker();
  const rejectedCount = getRejectedEntries().length;
  if (rejectedCount > rejectedBefore) {
    toast(`${rejectedCount - rejectedBefore} entrée(s) illisible(s) mise(s) de côté (onglet Sauvegarde)`, { durationMs: 6000 });
  }

  const isLocallyEmpty = !profile.configured && meals.length === 0 && measures.length === 0 && savedFoods.length === 0 && !isDemoMode;
  const restored = isLocallyEmpty ? await hydrateFromIdbIfEmpty() : false;
  if (restored) {
    reloadFromStorage(false);
    toast("Données restaurées depuis le miroir local");
  }
  if (hasQuarantinedKeys() && typeof window !== "undefined") {
    const scrollTop = () => scrollAppToTop();
    if (document.readyState === "complete") {
      requestAnimationFrame(scrollTop);
    } else {
      window.addEventListener("load", () => requestAnimationFrame(scrollTop), { once: true });
    }
  }
  if (!userInteractedOnStartup && !profile.configured && meals.length === 0 && measures.length === 0 && !isDemoMode && !hasQuarantinedKeys()) {
    openWelcomeModal();
  }
}

initAppState();
