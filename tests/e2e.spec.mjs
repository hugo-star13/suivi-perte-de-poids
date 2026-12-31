import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm"
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || "/").split("?")[0];
      const rel = cleanUrl === "/" ? "/index.html" : cleanUrl;
      const filePath = path.join(ROOT, rel);
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function runViewportChecks(browser, baseUrl, viewport, label) {
  const ctx = await browser.newContext({ viewport, colorScheme: "dark" });
  const page = await ctx.newPage();
  const errors = [];
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__cspViolations.push({
        effectiveDirective: e.effectiveDirective,
        violatedDirective: e.violatedDirective,
        blockedURI: e.blockedURI
      });
    });
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto(baseUrl, { waitUntil: "networkidle" });

  // 1. System dark theme applied automatically + manual toggle round-trip
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(theme, "dark", `[${label}] expected dark theme from system preference`);

  // 2. Inline onboarding card on empty storage (no blocking #welcomeModal) + single-banner queue in demo mode
  assert.equal(await page.locator("#welcomeModal").count(), 0, `[${label}] expected #welcomeModal to be removed`);
  await page.waitForSelector("#setupBanner:not(.hidden)");
  assert.equal(await page.locator("#setupBanner #bannerRestoreBtn").count(), 1, `[${label}] expected Restore button in #setupBanner`);
  assert.equal(await page.locator("#setupBanner #goToCalcBtn").count(), 1, `[${label}] expected Configure profile button in #setupBanner`);
  assert.equal(await page.locator("#setupBanner #bannerDemoBtn").count(), 1, `[${label}] expected Demo button in #setupBanner`);
  assert.equal(await page.locator("#tab-dash > .banner:not(.hidden)").count(), 1, `[${label}] expected exactly 1 visible banner on empty storage`);

  await page.click("#bannerDemoBtn");
  await page.waitForSelector("#demoModeBanner:not(.hidden)");
  await page.waitForSelector("#setupBanner.hidden", { state: "hidden" });
  await page.waitForSelector("#phaseSuggestionBanner.hidden", { state: "hidden" });
  assert.equal(await page.locator("#tab-dash > .banner:not(.hidden)").count(), 1, `[${label}] expected single-banner cap when demo and phase suggestion both qualify`);
  const kpiText = await page.textContent("#kpiKcal");
  assert.match(kpiText, /kcal/, `[${label}] expected populated KPI kcal`);
  const themeToggleId = viewport.width >= 900 ? "#themeToggleDesk" : "#themeToggleMob";
  await page.click(themeToggleId);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light", `[${label}] expected light theme after toggle`);
  await page.click(themeToggleId);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark", `[${label}] expected dark theme restored`);

  // 3. Switch to Journal, check quick-log, manual full macros (auto kcal), and range filters
  await page.click(`[data-tab="log"] >> visible=true`);
  await page.click("#quickAddMealBtn");
  await page.click("#manualExtraDetails > summary");
  await page.fill("#mealName", "Test macro auto");
  await page.fill("#mealP", "10");
  await page.fill("#mealL", "5");
  await page.fill("#mealG", "20");
  await page.click("#addMealBtn");
  const mealTable = await page.textContent("#mealList");
  assert.ok(mealTable.includes("Test macro auto") && mealTable.includes("165"), `[${label}] auto kcal (165) missing`);

  for (const r of ["7d", "14d", "30d", "all"]) {
    await page.click(`[data-cal-range="${r}"]`);
    const bars = await page.locator("#calorieChart rect").count();
    assert.ok(bars > 0, `[${label}] expected bars in #calorieChart for ${r}`);
  }

  // 4. Offline favorites chip loads product into results
  await page.click(".saved-food-chip .chip-load >> nth=0");
  const offCount = await page.locator("#foodSearchResults .off-item").count();
  assert.equal(offCount, 1, `[${label}] expected offline favorite loaded`);

  // 5. Menu & Courses single copy button, readable list & phase scaling
  await page.click(`[data-tab="menu"] >> visible=true`);
  assert.equal(await page.locator("#copyJsonBtn").count(), 1);
  await page.click("#readableCoursesDetails > summary");
  assert.ok((await page.locator("#readableCoursesWrap .ing-chip").count()) > 0, `[${label}] expected readable shopping chips`);
  await page.click('#menuPhasePills [data-phase="plateau1"]');
  const jsonText = await page.inputValue("#jsonBox");
  assert.ok(jsonText.includes("Plateau 1"), `[${label}] expected Plateau 1 in shopping JSON`);

  // 6. Batch Dimanche per-step checkbox updates lot progress & keeps focus
  await page.click(`[data-tab="batch"] >> visible=true`);
  const targetChk = page.locator('#batchChecklist .recipe-steps input[type="checkbox"] >> nth=0');
  const stepId = await targetChk.getAttribute("data-step-id");
  const lotGroup = await targetChk.getAttribute("data-lot-group");
  const beforeProg = await page.textContent(`[data-lot-prog="${lotGroup}"]`);
  await targetChk.focus();
  await targetChk.click();
  const afterProg = await page.textContent(`[data-lot-prog="${lotGroup}"]`);
  assert.notEqual(afterProg, beforeProg, `[${label}] expected ${lotGroup} progress badge to update`);
  const focusedId = await page.evaluate(() => document.activeElement?.getAttribute("data-step-id"));
  assert.equal(focusedId, stepId, `[${label}] expected checkbox focus to remain preserved`);

  // 7. Measures & multi-curve chart + profile collapsed advanced fields
  await page.click(`[data-tab="meta"] >> visible=true`);
  assert.equal(await page.locator("#profileAdvancedDetails").evaluate(el => el.open), false, `[${label}] expected #profileAdvancedDetails collapsed by default`);
  assert.equal(await page.locator("#pMuscle").count(), 1, `[${label}] expected #pMuscle in profile calculator`);
  await page.click(`[data-tab="measures"] >> visible=true`);
  assert.equal(await page.locator("#measureSummaryGrid .stat-box").count(), 4, `[${label}] expected 4 summary cards`);
  await page.click('#chartMetricPills [data-metric="muscle"]');
  await page.click('#chartMetricPills [data-metric="lean"]');
  assert.ok((await page.locator("#weightChart polyline").count()) >= 3, `[${label}] expected >=3 chart curves`);

  // 8. Backup round-trip (UI export button timestamp + wipe + paste restore)
  await page.click(`[data-tab="backup"] >> visible=true`);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#exportBackupBtn")
  ]);
  assert.match(download.suggestedFilename(), /^suivi_poids_\d{4}-\d{2}-\d{2}\.json$/, `[${label}] unexpected download name`);
  const lastBackupTxt = await page.textContent("#lastBackupDate");
  assert.ok(!lastBackupTxt.includes("aucune enregistrée"), `[${label}] expected #lastBackupDate updated after export`);
  const backupJson = await page.evaluate(async () => {
    const { buildBackupObject } = await import("./js/storage.js");
    return JSON.stringify(buildBackupObject({
      profile: { configured: true, sex: "male", age: 30, heightCm: 178, weightKg: 82, targetWeightKg: 76, bodyFatPct: 20, leanMassKg: 65.6, useKatch: true, activity: 1.55, tdeeOverride: null, trainDays: 3, deficitTrain: 375, deficitOff: 625, protPerKg: 2.0, fatPerKg: 0.8 },
      dayType: "train",
      metaPhase: "plateau1",
      rotationIdx: 1,
      meals: [{ id: "t1", date: "2026-12-30", name: "Repas test", kcal: 500, p: 40, l: 15, g: 50, source: "plan" }],
      measures: [{ id: "m1", date: "2026-12-30", weight: 82, fat: 20, muscle: 42, lean: 65.6, water: 58 }],
      checkedSteps: { s1: true },
      savedFoods: []
    }));
  });
  page.once("dialog", (d) => d.accept());
  await page.click("#wipeDataBtn");
  await page.waitForSelector("#setupBanner:not(.hidden)", { state: "attached" });
  await page.fill("#pasteBackupBox", backupJson);
  await page.click("#restorePasteBtn");
  const status = await page.textContent("#backupStatus");
  assert.match(status, /Restauré \(1 repas, 1 mesure\)/, `[${label}] unexpected restore status: ${status}`);

  // 9. Meal delete undo toast restores meal and calorie totals
  await page.click(`[data-tab="log"] >> visible=true`);
  await page.click("#quickAddMealBtn");
  const mealRowsBeforeDel = await page.locator("#mealList [data-del-meal]").count();
  const kcalBeforeDel = await page.textContent("#kcalSummary");
  await page.locator("#mealList [data-del-meal]").first().click();
  assert.equal(await page.locator("#mealList [data-del-meal]").count(), mealRowsBeforeDel - 1, `[${label}] expected meal row removed`);
  await page.waitForSelector("#toast.show .toast-action");
  assert.equal((await page.textContent("#toast .toast-action")).trim(), "Annuler", `[${label}] expected Annuler button in meal undo toast`);
  await page.click("#toast .toast-action");
  assert.equal(await page.locator("#mealList [data-del-meal]").count(), mealRowsBeforeDel, `[${label}] expected meal row restored after undo`);
  assert.equal(await page.textContent("#kcalSummary"), kcalBeforeDel, `[${label}] expected calorie summary restored after undo`);

  // 10. Measure delete undo toast restores measure, chart, and dashboard KPIs
  await page.click(`[data-tab="measures"] >> visible=true`);
  const measRowsBeforeDel = await page.locator("#measureTable [data-del-measure]").count();
  const summaryBeforeDel = await page.textContent("#measureSummaryGrid");
  await page.locator("#measureTable [data-del-measure]").first().click();
  assert.equal(await page.locator("#measureTable [data-del-measure]").count(), measRowsBeforeDel - 1, `[${label}] expected measure row removed`);
  await page.waitForSelector("#toast.show .toast-action");
  assert.equal((await page.textContent("#toast .toast-action")).trim(), "Annuler", `[${label}] expected Annuler button in measure undo toast`);
  await page.click("#toast .toast-action");
  assert.equal(await page.locator("#measureTable [data-del-measure]").count(), measRowsBeforeDel, `[${label}] expected measure row restored after undo`);
  assert.equal(await page.textContent("#measureSummaryGrid"), summaryBeforeDel, `[${label}] expected measure summary restored after undo`);

  // 11. Simulated QuotaExceededError suppresses success toast and shows persistent storage error banner with JSON export
  await page.click(`[data-tab="log"] >> visible=true`);
  await page.evaluate(() => {
    window.__origSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      const err = new DOMException("Quota exceeded", "QuotaExceededError");
      throw err;
    };
  });
  await page.click("#quickAddMealBtn");
  await page.waitForSelector("#storageErrorBanner:not(.hidden)");
  const toastTextAfterQuota = (await page.textContent("#toast")).trim();
  assert.ok(!toastTextAfterQuota.includes("Repas du plan ajouté"), `[${label}] false success toast shown under QuotaExceededError: ${toastTextAfterQuota}`);
  const [emergencyDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#storageErrorExportBtn")
  ]);
  assert.match(emergencyDownload.suggestedFilename(), /^suivi_poids_\d{4}-\d{2}-\d{2}\.json$/, `[${label}] unexpected emergency export filename`);
  await page.evaluate(() => {
    if (window.__origSetItem) Storage.prototype.setItem = window.__origSetItem;
  });

  // 12. Corrupt JSON in seche_meals triggers quarantine recovery banner, preserves raw value, and restores from IndexedDB mirror
  // First ensure a valid non-demo backup is persisted to IndexedDB mirror
  await page.click(`[data-tab="backup"] >> visible=true`);
  await page.fill("#pasteBackupBox", backupJson);
  page.once("dialog", (d) => d.accept());
  await page.click("#restorePasteBtn");
  await page.waitForTimeout(250);
  const corruptPayload = '[{"id":"corrupt_1","name":"Cassé"';
  await page.evaluate((raw) => {
    localStorage.setItem("seche_meals", raw);
  }, corruptPayload);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("#quarantineRecoveryBanner:not(.hidden)");
  const preservedRaw = await page.evaluate(() => localStorage.getItem("seche_meals"));
  assert.equal(preservedRaw, corruptPayload, `[${label}] corrupt seche_meals was overwritten on load`);
  const [quarantineDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#quarantineExportRawBtn")
  ]);
  assert.match(quarantineDownload.suggestedFilename(), /^suivi_poids_quarantaine_\d{4}-\d{2}-\d{2}\.json$/, `[${label}] unexpected quarantine export filename`);
  await page.click("#quarantineRestoreIdbBtn");
  await page.waitForSelector("#quarantineRecoveryBanner", { state: "hidden" });
  const restoredMealsJson = await page.evaluate(() => localStorage.getItem("seche_meals"));
  assert.ok(restoredMealsJson && restoredMealsJson.includes("Repas test"), `[${label}] expected meals restored from IndexedDB mirror`);

  // 13. Core 5-field profile save with defaults + auto-open advanced details on error + banner promotion
  await page.click(`[data-tab="backup"] >> visible=true`);
  page.once("dialog", (d) => d.accept());
  await page.click("#wipeDataBtn");
  await page.click(`[data-tab="meta"] >> visible=true`);
  await page.fill("#pAge", "31");
  await page.fill("#pHeight", "178");
  await page.fill("#pWeight", "82");
  await page.fill("#pTargetWeight", "76");
  // Trigger an advanced validation error while collapsed -> details should auto-open
  await page.evaluate(() => {
    const det = document.getElementById("profileAdvancedDetails");
    det.open = false;
    document.getElementById("pProtPerKg").value = "9.9";
  });
  await page.click("#saveProfileBtn");
  assert.equal(await page.locator("#profileAdvancedDetails").evaluate(el => el.open), true, `[${label}] expected #profileAdvancedDetails to auto-open on advanced field error`);
  // Fix advanced value, collapse details, and save using only the 5 core fields + defaults
  await page.fill("#pProtPerKg", "2");
  await page.evaluate(() => { document.getElementById("profileAdvancedDetails").open = false; });
  await page.click("#saveProfileBtn");
  await page.click(`[data-tab="dash"] >> visible=true`);
  assert.match(await page.textContent("#kpiKcal"), /kcal/, `[${label}] expected dashboard KPI updated after saving 5 core fields`);

  // Queue test: backupReminderBanner + phaseSuggestionBanner both qualify -> backup shows first, dismiss promotes phase suggestion
  await page.evaluate(() => {
    const d = new Date(Date.now() - 25 * 86400000).toISOString().slice(0, 10);
    const prof = JSON.parse(localStorage.getItem("seche_profile"));
    prof.startDate = d;
    localStorage.setItem("seche_profile", JSON.stringify(prof));
    localStorage.setItem("seche_phase_started_at", d);
    localStorage.removeItem("seche_last_backup");
    localStorage.removeItem("seche_backup_remind_dismissed");
    localStorage.removeItem("seche_phase_suggest_dismissed");
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("#backupReminderBanner:not(.hidden)");
  await page.waitForSelector("#phaseSuggestionBanner.hidden", { state: "hidden" });
  assert.equal(await page.locator("#tab-dash > .banner:not(.hidden)").count(), 1, `[${label}] expected 1 visible banner before dismiss`);
  await page.click("#reminderDismissBtn");
  await page.waitForSelector("#backupReminderBanner.hidden", { state: "hidden" });
  await page.waitForSelector("#phaseSuggestionBanner:not(.hidden)");
  assert.equal(await page.locator("#tab-dash > .banner:not(.hidden)").count(), 1, `[${label}] expected 1 visible banner after promoting phase suggestion`);

  assert.deepEqual(errors, [], `[${label}] unexpected errors:\n${errors.join("\n")}`);
  const cspViolations = await page.evaluate(() => window.__cspViolations || []);
  assert.deepEqual(cspViolations, [], `[${label}] unexpected CSP violations:\n${JSON.stringify(cspViolations)}`);
  await ctx.close();
  console.log(`E2E ${label}: OK`);
}

function startUnauthorizedCanaryServer() {
  return new Promise((resolve) => {
    let requestCount = 0;
    const server = http.createServer((req, res) => {
      requestCount++;
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Access-Control-Allow-Origin": "*"
      });
      res.end("canary");
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${addr.port}/csp-canary`,
        getRequestCount: () => requestCount
      });
    });
  });
}

async function runCspVerification(browser, baseUrl) {
  const canary = await startUnauthorizedCanaryServer();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  try {
    await page.addInitScript(() => {
      window.__initialCspViolations = [];
      document.addEventListener("securitypolicyviolation", (e) => {
        if (!window.__cspTestActive) {
          window.__initialCspViolations.push(e.effectiveDirective);
        }
      });
    });
    await page.goto(baseUrl, { waitUntil: "networkidle" });

    const initialViolations = await page.evaluate(() => window.__initialCspViolations || []);
    assert.deepEqual(initialViolations, [], `Unexpected CSP violations on initial load: ${initialViolations.join(", ")}`);

    const result = await page.evaluate(async (canaryUrl) => {
      window.__cspTestActive = true;
      const violations = [];
      document.addEventListener("securitypolicyviolation", (e) => {
        violations.push(e.effectiveDirective);
      });

      window.__cspCanary = "blocked";
      const s = document.createElement("script");
      s.textContent = 'window.__cspCanary = "inline_unblocked";';
      document.head.appendChild(s);

      let fetchSucceeded = false;
      try {
        const res = await fetch(canaryUrl);
        fetchSucceeded = res.ok;
      } catch (_) {
        fetchSucceeded = false;
      }

      // Allow queued securitypolicyviolation events to dispatch
      await new Promise((r) => setTimeout(r, 50));

      return {
        inlineScriptExecuted: window.__cspCanary !== "blocked",
        fetchSucceeded,
        violations
      };
    }, canary.url);

    assert.equal(result.inlineScriptExecuted, false, "Expected inline script to be blocked by CSP");
    assert.equal(result.fetchSucceeded, false, "Expected unauthorized cross-origin fetch to be blocked by CSP");
    assert.equal(canary.getRequestCount(), 0, "Expected unauthorized canary server to receive 0 requests");
    assert.ok(result.violations.length >= 2, `Expected at least 2 securitypolicyviolation events, got ${result.violations.length}: ${result.violations.join(", ")}`);
    assert.ok(
      result.violations.some((d) => d === "script-src-elem" || d === "script-src"),
      `Expected script-src violation in ${JSON.stringify(result.violations)}`
    );
    assert.ok(
      result.violations.includes("connect-src"),
      `Expected connect-src violation in ${JSON.stringify(result.violations)}`
    );
    console.log(`E2E CSP enforcement: OK (${result.violations.join(", ")})`);
  } finally {
    await ctx.close();
    canary.server.close();
  }
}

const { server, url } = await startStaticServer();
let browser;
try {
  const launchOpts = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
    : {};
  browser = await chromium.launch(launchOpts);
  await runCspVerification(browser, url);
  await runViewportChecks(browser, url, { width: 1280, height: 800 }, "Desktop 1280x800");
  await runViewportChecks(browser, url, { width: 360, height: 800 }, "Mobile 360x800");
} finally {
  if (browser) await browser.close();
  server.close();
}
