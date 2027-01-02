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

  // 2. Welcome modal visible on empty storage -> Escape closes it, reopen via reload & load demo
  await page.waitForSelector("#welcomeModal:not(.hidden)");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#welcomeModal.hidden", { state: "attached" });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("#welcomeModal:not(.hidden)");
  await page.click("#welcomeDemoBtn");
  await page.waitForSelector("#demoModeBanner:not(.hidden)");
  await page.waitForSelector("#phaseSuggestionBanner:not(.hidden)");
  await page.click("#applyPhaseSuggestionBtn");
  assert.match(await page.textContent("#metaPhaseSuggestionBox"), /Plateau 1/, `[${label}] expected Plateau 1 suggestion in Plan`);
  await page.click(`[data-tab="dash"] >> visible=true`);
  await page.click("#dismissPhaseSuggestionBtn");
  await page.waitForSelector("#phaseSuggestionBanner.hidden", { state: "attached" });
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

  // 3b. Keyboard navigation & live readout on #calorieChart
  await page.click('[data-cal-range="7d"]');
  assert.equal(await page.getAttribute("#calorieChart", "role"), "group", `[${label}] expected role="group" on #calorieChart`);
  assert.equal(await page.locator('#calorieChart .chart-point[tabindex="0"]').count(), 1, `[${label}] expected single roving tabindex=0 on #calorieChart`);
  const firstCalPoint = page.locator('#calorieChart .chart-point[tabindex="0"]');
  await firstCalPoint.focus();
  await page.keyboard.press("Home");
  const calHomeReadout = (await page.textContent("#calorieChartReadout")).trim();
  assert.ok(calHomeReadout.length > 0, `[${label}] expected #calorieChartReadout populated on Home`);
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(100);
  const calNextReadout = (await page.textContent("#calorieChartReadout")).trim();
  assert.notEqual(calNextReadout, calHomeReadout, `[${label}] expected #calorieChartReadout to update on ArrowRight`);
  await page.keyboard.press("End");
  await page.waitForTimeout(100);
  const calEndIdx = await page.evaluate(() => document.activeElement?.getAttribute("data-chart-index"));
  const calCount = await page.locator("#calorieChart .chart-point").count();
  assert.equal(Number(calEndIdx), calCount - 1, `[${label}] expected End key to focus last day in #calorieChart`);

  // 3c. Post-delete focus restoration in #mealList
  const firstDelMeal = page.locator("#mealList [data-del-meal] >> nth=0");
  await firstDelMeal.focus();
  await page.keyboard.press("Enter");
  const mealFocusAfterDel = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    isDel: document.activeElement?.hasAttribute("data-del-meal"),
    id: document.activeElement?.id
  }));
  assert.ok(mealFocusAfterDel.isDel || mealFocusAfterDel.id === "quickMealSelect", `[${label}] expected focus preserved after meal delete, got ${JSON.stringify(mealFocusAfterDel)}`);

  // 4. Offline favorites chip loads product into results & aligns accessible name with visible text
  const chipNamesOk = await page.evaluate(() => {
    const chips = Array.from(document.querySelectorAll(".saved-food-chip .chip-load"));
    return chips.length > 0 && chips.every(btn => {
      const visible = Array.from(btn.childNodes)
        .filter(n => !(n.nodeType === 1 && n.getAttribute("aria-hidden") === "true"))
        .map(n => n.textContent)
        .join("")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      const name = (btn.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().toLowerCase();
      return name.includes(visible);
    });
  });
  assert.ok(chipNamesOk, `[${label}] expected button.chip-load aria-label to include visible text`);
  await page.click(".saved-food-chip .chip-load >> nth=0");
  const offCount = await page.locator("#foodSearchResults .off-item").count();
  assert.equal(offCount, 1, `[${label}] expected offline favorite loaded`);

  // 4b. Post-delete focus restoration in #savedFoodsWrap
  const firstDelSaved = page.locator("#savedFoodsWrap [data-del-saved] >> nth=0");
  await firstDelSaved.focus();
  await page.keyboard.press("Enter");
  const savedFocusAfterDel = await page.evaluate(() => ({
    isDel: document.activeElement?.hasAttribute("data-del-saved"),
    id: document.activeElement?.id
  }));
  assert.ok(savedFocusAfterDel.isDel || savedFocusAfterDel.id === "foodSearchQuery", `[${label}] expected focus preserved after saved-food delete, got ${JSON.stringify(savedFocusAfterDel)}`);

  // 5. Menu & Courses single copy button, readable list & phase scaling
  await page.click(`[data-tab="menu"] >> visible=true`);
  assert.equal(await page.locator("#copyJsonBtn").count(), 1);
  assert.equal(await page.locator("#readableCoursesWrap").isVisible(), true, `[${label}] expected the shopping list open by default`);
  assert.ok((await page.locator("#readableCoursesWrap .ing-chip").count()) > 0, `[${label}] expected readable shopping chips`);
  await page.click("#tab-menu [data-goto-plan]");
  await page.click('#metaPhasePills [data-phase="plateau1"]');
  await page.click(`[data-tab="menu"] >> visible=true`);
  assert.match(await page.textContent("#menuPhaseBadge"), /Plateau 1/);
  const jsonText = await page.inputValue("#jsonBox");
  assert.ok(jsonText.includes("Plateau 1"), `[${label}] expected Plateau 1 in shopping JSON`);

  // 6. Batch Dimanche per-step checkbox updates lot progress & keeps focus
  await page.click(`[data-tab="batch"] >> visible=true`);
  const targetChk = page.locator('#batchChecklist details[open] .recipe-steps input[type="checkbox"] >> nth=0');
  const stepId = await targetChk.getAttribute("data-step-id");
  const lotGroup = await targetChk.getAttribute("data-lot-group");
  const beforeProg = await page.textContent(`[data-lot-prog="${lotGroup}"]`);
  await targetChk.focus();
  await targetChk.click();
  const afterProg = await page.textContent(`[data-lot-prog="${lotGroup}"]`);
  assert.notEqual(afterProg, beforeProg, `[${label}] expected ${lotGroup} progress badge to update`);
  const focusedId = await page.evaluate(() => document.activeElement?.getAttribute("data-step-id"));
  assert.equal(focusedId, stepId, `[${label}] expected checkbox focus to remain preserved`);

  // 6b. Dish picker: only the selected dishes end up in the recipe checklist
  const batchTitles = () => page.locator("#batchChecklist .batch-step-head strong").allTextContents();
  assert.equal((await batchTitles()).length, 8, `[${label}] expected the 8 steps with every dish selected`);
  await page.click("#editBatchSelectionBtn");
  assert.equal(await page.locator("#batchPickerList [data-batch-slot]:checked").count(), 6);
  assert.equal(await page.locator("#batchRecipeView").isVisible(), false);
  await page.click('[data-batch-preset="none"]');
  assert.equal(await page.locator("#validateBatchBtn").isDisabled(), true, `[${label}] expected empty selection to be refused`);
  await page.click('[data-batch-preset="mains"]');
  await page.click("#validateBatchBtn");
  assert.equal((await batchTitles()).some(t => t.includes("Petit-déjeuner")), false, `[${label}] expected no breakfast step`);
  assert.equal(await page.locator('#batchChecklist [data-step-id="s1"]').isChecked(), false, `[${label}] expected shared steps unticked after a change`);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "batchTitle");

  await page.click("#editBatchSelectionBtn");
  await page.click('[data-batch-preset="none"]');
  await page.check('[data-batch-slot="a_lunch"]');
  const pickerOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(pickerOverflow, false, `[${label}] expected no horizontal overflow in dish picker`);
  await page.click("#validateBatchBtn");
  const soloTitles = await batchTitles();
  assert.deepEqual(soloTitles.map(t => t.split(".")[0]), ["1", "2", "3", "4"], `[${label}] unexpected steps: ${soloTitles.join(" | ")}`);
  assert.match(soloTitles[2], /Lot A — Déjeuner/);
  const soloTxt = await page.textContent("#batchRecipeView");
  assert.ok(!/Lot B —|Lot B :|Dîner Lot|Four \d/.test(soloTxt), `[${label}] unselected dishes leaked into the recipe`);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("seche_batch_sel"))), ["a_lunch"]);

  await page.click("#editBatchSelectionBtn");
  await page.click('[data-batch-preset="none"]');
  await page.check('[data-batch-slot="breakfast"]');
  await page.click("#validateBatchBtn");
  assert.equal((await batchTitles()).length, 1, `[${label}] expected a single breakfast step`);

  // A new rotation brings new dishes, so the picker comes back with everything ticked
  await page.click(`[data-tab="menu"] >> visible=true`);
  await page.click("#genMenuBtn");
  await page.click(`[data-tab="batch"] >> visible=true`);
  assert.equal(await page.locator("#batchPicker").isVisible(), true, `[${label}] expected picker after a new rotation`);
  assert.equal(await page.locator("#batchPickerList [data-batch-slot]:checked").count(), 6);

  // 7. Measures & multi-curve chart + profile musclePct field & error alert semantics
  await page.click(`[data-tab="meta"] >> visible=true`);
  assert.equal(await page.locator("#pMuscle").count(), 1, `[${label}] expected #pMuscle in profile calculator`);
  assert.equal(await page.getAttribute("#profileFormError", "role"), "alert", `[${label}] expected role="alert" on #profileFormError`);
  assert.equal(await page.getAttribute("#profileFormError", "aria-atomic"), "true", `[${label}] expected aria-atomic="true" on #profileFormError`);
  const origAge = await page.inputValue("#pAge");
  await page.fill("#pAge", "5");
  await page.waitForSelector("#profileFormError:not(.hidden)");
  assert.equal(await page.getAttribute("#pAge", "aria-invalid"), "true", `[${label}] expected aria-invalid="true" on #pAge`);
  assert.equal(await page.getAttribute("#pAge", "aria-describedby"), "profileFormError", `[${label}] expected aria-describedby="profileFormError" on #pAge`);
  await page.fill("#pAge", origAge);
  await page.waitForSelector("#profileFormError", { state: "hidden" });
  assert.equal(await page.getAttribute("#pAge", "aria-invalid"), null, `[${label}] expected aria-invalid cleared on #pAge`);

  await page.click(`[data-tab="measures"] >> visible=true`);
  assert.equal(await page.locator("#measureSummaryGrid .stat-box").count(), 4, `[${label}] expected 4 summary cards`);
  await page.click('#chartMetricPills [data-metric="muscle"]');
  await page.click('#chartMetricPills [data-metric="lean"]');
  assert.ok((await page.locator("#weightChart polyline").count()) >= 3, `[${label}] expected >=3 chart curves`);

  // 7b. Keyboard navigation, series switch & readout on #weightChart
  assert.equal(await page.getAttribute("#weightChart", "role"), "group", `[${label}] expected role="group" on #weightChart`);
  assert.equal(await page.locator('#weightChart .chart-point[tabindex="0"]').count(), 1, `[${label}] expected single roving tabindex=0 on #weightChart`);
  const activeWeightPt = page.locator('#weightChart .chart-point[tabindex="0"]');
  await activeWeightPt.focus();
  const initialMetric = await page.evaluate(() => document.activeElement?.getAttribute("data-metric"));
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(100);
  const switchedMetric = await page.evaluate(() => document.activeElement?.getAttribute("data-metric"));
  assert.notEqual(switchedMetric, initialMetric, `[${label}] expected ArrowDown to switch metric series on #weightChart`);
  const weightReadout = (await page.textContent("#weightChartReadout")).trim();
  assert.ok(weightReadout.length > 0, `[${label}] expected #weightChartReadout populated`);

  // 7c. Post-delete focus restoration in #measureTable
  const firstDelMeasure = page.locator("#measureTable [data-del-measure] >> nth=0");
  await firstDelMeasure.focus();
  await page.keyboard.press("Enter");
  const measureFocusAfterDel = await page.evaluate(() => ({
    isDel: document.activeElement?.hasAttribute("data-del-measure"),
    id: document.activeElement?.id
  }));
  assert.ok(measureFocusAfterDel.isDel || measureFocusAfterDel.id === "mWeight", `[${label}] expected focus preserved after measure delete, got ${JSON.stringify(measureFocusAfterDel)}`);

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
  await page.waitForFunction(async () => {
    return await new Promise((resolve) => {
      try {
        const req = indexedDB.open("suivi_poids_db", 1);
        req.onerror = () => resolve(false);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("kv")) {
            db.close();
            resolve(false);
            return;
          }
          const tx = db.transaction("kv", "readonly");
          const getReq = tx.objectStore("kv").get("snapshot_v1");
          getReq.onsuccess = () => {
            const snap = getReq.result;
            db.close();
            resolve(Boolean(snap && Array.isArray(snap.meals) && snap.meals.some((m) => m.name === "Repas test")));
          };
          getReq.onerror = () => {
            db.close();
            resolve(false);
          };
        };
      } catch (_) {
        resolve(false);
      }
    });
  }, { timeout: 5000 });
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

// Encrypted Gist backup through the real UI, against a fake GitHub API: send, wipe, get back.
// Also covers the day-to-day data rules (past targets, rotation ticks, copy undo, quarantine reset).
async function runGistAndDataSafetyFlow(browser, baseUrl, viewport, label) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block" });
  const token = "test_token_placeholder";
  const passphrase = "PassphraseLongue123!";
  const gistId = "abcdef0123456789abcdef0123456789";
  const requests = [];
  let gistFiles = null;
  await ctx.route("https://api.github.com/**", async (route) => {
    const req = route.request();
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    requests.push({ method: req.method(), url: req.url(), body: req.postData() || "" });
    if (req.method() !== "GET") gistFiles = JSON.parse(req.postData()).files;
    return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ id: gistId, files: gistFiles, updated_at: "2026-12-31T00:00:00Z" }) });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  const openTab = (id) => page.click(`[data-tab="${id}"] >> visible=true`);
  const readData = () => page.evaluate(() => Object.fromEntries(
    ["seche_profile", "seche_meals", "seche_measures", "seche_batch_chk", "seche_rot", "seche_meta_phase", "seche_batch_sel"].map(k => [k, localStorage.getItem(k)])
  ));

  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.keyboard.press("Escape");
  const days = await page.evaluate(async () => {
    const { getTodayYmd, addDaysYmd } = await import("./js/utils.js");
    const { buildBackupObject } = await import("./js/storage.js");
    const today = getTodayYmd();
    const yesterday = addDaysYmd(today, -1);
    const backup = buildBackupObject({
      profile: { configured: true, sex: "male", age: 30, heightCm: 178, weightKg: 82, targetWeightKg: 76, bodyFatPct: 20, leanMassKg: 65.6, useKatch: true, activity: 1.55, tdeeOverride: null, trainDays: 3, deficitTrain: 375, deficitOff: 625, protPerKg: 2.0, fatPerKg: 0.8 },
      dayType: "avg", metaPhase: "plateau1", rotationIdx: 1,
      meals: [
        { id: "y1", date: yesterday, name: "Repas d'hier", kcal: 500, p: 40, l: 15, g: 50, source: "plan" },
        { id: "y2", date: yesterday, name: "Dîner d'hier", kcal: 600, p: 45, l: 20, g: 60, source: "plan" }
      ],
      measures: [{ id: "m1", date: yesterday, weight: 82, fat: 20, muscle: 42, lean: 65.6, water: 58 }],
      checkedSteps: { s1: true, s2: true }, savedFoods: [], batchSelection: ["a_lunch", "b_lunch"]
    });
    document.getElementById("pasteBackupBox").value = JSON.stringify(backup);
    return { today, yesterday };
  });
  await openTab("backup");
  await page.click("#restorePasteBtn");
  await page.waitForFunction(() => /Restauré/.test(document.getElementById("backupStatus").textContent));

  // Gist round trip
  const before = await readData();
  await page.evaluate(() => document.querySelectorAll("#tab-backup details").forEach(d => { d.open = true; }));
  await page.fill("#gistToken", token);
  await page.fill("#gistPassphrase", passphrase);
  await page.click("#gistPushBtn");
  await page.waitForFunction(() => /envoyée/.test(document.getElementById("gistSyncStatus").textContent));
  assert.equal(requests[0].method, "POST");
  for (const secret of [token, passphrase, "Repas d'hier", "weightKg"]) {
    assert.ok(!requests[0].body.includes(secret), `[${label}] "${secret}" was sent in clear to the Gist`);
  }
  await page.click("#wipeDataBtn");
  await page.waitForFunction(() => !localStorage.getItem("seche_meals") || localStorage.getItem("seche_meals") === "[]");
  await openTab("backup");
  await page.evaluate(() => document.querySelectorAll("#tab-backup details").forEach(d => { d.open = true; }));
  await page.fill("#gistToken", token);
  await page.fill("#gistId", gistId);
  await page.fill("#gistPassphrase", "mauvais-mot-de-passe");
  await page.click("#gistPullBtn");
  await page.waitForFunction(() => /échec|incorrect|impossible|invalide/i.test(document.getElementById("gistSyncStatus").textContent));
  assert.ok(!((await readData()).seche_meals || "").includes("Repas"), `[${label}] wrong passphrase must not restore anything`);
  await page.fill("#gistPassphrase", passphrase);
  await page.click("#gistPullBtn");
  await page.waitForFunction(() => (localStorage.getItem("seche_meals") || "").includes("Repas d'hier"));
  assert.deepEqual(await readData(), before, `[${label}] Gist round trip must give back identical data`);

  // Second send updates the same Gist (a token that is not remembered is asked again)
  await page.fill("#gistToken", token);
  await page.fill("#gistPassphrase", passphrase);
  await page.click("#gistPushBtn");
  await page.waitForFunction(() => /envoyée/.test(document.getElementById("gistSyncStatus").textContent));
  assert.equal(requests.at(-1).method, "PATCH");
  assert.ok(requests.at(-1).url.endsWith(gistId));

  // A past day keeps the average target whatever today's type is
  await openTab("log");
  await page.fill("#logDate", days.yesterday);
  await page.locator("#logDate").dispatchEvent("change");
  const pastSummary = await page.textContent("#kcalSummary");
  await openTab("dash");
  await page.click("#pillTrain");
  await openTab("log");
  assert.equal(await page.textContent("#kcalSummary"), pastSummary, `[${label}] today's type changed a past day`);

  // Weigh-in card: hidden after a recent weigh-in, shown when one is due, hidden again once done
  await openTab("dash");
  assert.equal(await page.locator("#quickWeighForm").isVisible(), false, `[${label}] weigh-in card shown the day after a weigh-in`);
  await page.evaluate(async () => {
    const { getTodayYmd, addDaysYmd } = await import("./js/utils.js");
    const list = JSON.parse(localStorage.getItem("seche_measures"));
    list[0].date = addDaysYmd(getTodayYmd(), -4);
    localStorage.setItem("seche_measures", JSON.stringify(list));
  });
  await page.reload({ waitUntil: "networkidle" });
  const countMeasures = () => page.evaluate(() => JSON.parse(localStorage.getItem("seche_measures")).length);
  await page.fill("#quickWeighInput", "500");
  await page.click("#quickWeighBtn");
  assert.equal(await countMeasures(), 1, `[${label}] impossible weight accepted`);
  await page.fill("#quickWeighInput", "81.6");
  await page.click("#quickWeighBtn");
  assert.equal(await countMeasures(), 2);
  assert.equal(await page.locator("#quickWeighForm").isVisible(), false, `[${label}] weigh-in card still shown once done`);
  await page.click("#toast .toast-action");
  assert.equal(await countMeasures(), 1, `[${label}] weigh-in undo failed`);
  await page.waitForSelector("#quickWeighForm:not(.hidden)");

  // "Logger un repas" comes back to today; copying yesterday can be undone
  await openTab("dash");
  await page.click("#goToLogBtn");
  assert.equal(await page.inputValue("#logDate"), days.today);
  await page.click("#copyYesterdayBtn");
  assert.equal(await page.locator("#mealList [data-del-meal]").count(), 2);
  await page.click("#toast .toast-action");
  assert.equal(await page.locator("#mealList [data-del-meal]").count(), 0, `[${label}] copy undo failed`);

  // Latest day visible in the chart without scrolling
  await page.click('[data-cal-range="30d"]');
  await page.waitForTimeout(150);
  const lastBarVisible = await page.evaluate(() => {
    const pt = [...document.querySelectorAll("#calorieChart .chart-point")].at(-1).getBoundingClientRect();
    return pt.left + pt.width / 2 > 0 && pt.left + pt.width / 2 < window.innerWidth;
  });
  assert.equal(lastBarVisible, true, `[${label}] today is off screen in the calorie chart`);

  // A new rotation starts unticked
  await openTab("menu");
  await page.click("#genMenuBtn");
  assert.equal(await page.evaluate(() => localStorage.getItem("seche_batch_chk")), "{}");

  // Quarantine reset keeps the healthy copy and can restore it
  await page.waitForTimeout(700); // mirror debounce
  await page.evaluate(() => localStorage.setItem("seche_meals", '[{"id":"x"'));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("#quarantineRecoveryBanner:not(.hidden)");
  await page.click("#quarantineClearBtn");
  await page.waitForSelector("#quarantineRecoveryBanner", { state: "hidden" });
  await openTab("backup");
  await page.waitForSelector("#recoveryCard:not(.hidden)");
  await page.click("#restoreBeforeResetBtn");
  await page.waitForFunction(() => (localStorage.getItem("seche_meals") || "").includes("Repas d'hier"));

  assert.deepEqual(errors, [], `[${label}] unexpected errors: ${errors.join(" | ")}`);
  await ctx.close();
  console.log(`E2E Gist backup & data safety (${label}): OK`);
}

const { server, url } = await startStaticServer();
let browser;
try {
  const launchOpts = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
    : {};
  browser = await chromium.launch(launchOpts);
  // Optional argument: run a single flow (csp, desktop, mobile, gist-desktop, gist-mobile)
  const only = process.argv[2];
  const desktop = { width: 1280, height: 800 };
  const mobile = { width: 360, height: 800 };
  const flows = {
    csp: () => runCspVerification(browser, url),
    desktop: () => runViewportChecks(browser, url, desktop, "Desktop 1280x800"),
    mobile: () => runViewportChecks(browser, url, mobile, "Mobile 360x800"),
    "gist-desktop": () => runGistAndDataSafetyFlow(browser, url, desktop, "Desktop"),
    "gist-mobile": () => runGistAndDataSafetyFlow(browser, url, mobile, "Mobile")
  };
  assert.ok(!only || flows[only], `Unknown flow: ${only}`);
  for (const [name, run] of Object.entries(flows)) {
    if (!only || only === name) await run();
  }
} finally {
  if (browser) await browser.close();
  server.close();
}
