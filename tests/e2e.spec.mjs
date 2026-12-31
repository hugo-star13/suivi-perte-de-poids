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
  ".png": "image/png"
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
  await page.waitForSelector("#welcomeModal.hidden");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("#welcomeModal:not(.hidden)");
  await page.click("#welcomeDemoBtn");
  await page.waitForSelector("#demoModeBanner:not(.hidden)");
  await page.waitForSelector("#phaseSuggestionBanner:not(.hidden)");
  assert.match(await page.textContent("#applyPhaseSuggestionBtn"), /Plateau 1/, `[${label}] expected Plateau 1 suggestion`);
  await page.click("#dismissPhaseSuggestionBtn");
  await page.waitForSelector("#phaseSuggestionBanner.hidden");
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
  await page.waitForSelector("#setupBanner:not(.hidden)");
  await page.fill("#pasteBackupBox", backupJson);
  await page.click("#restorePasteBtn");
  const status = await page.textContent("#backupStatus");
  assert.match(status, /Restauré \(1 repas, 1 mesure\)/, `[${label}] unexpected restore status: ${status}`);

  assert.deepEqual(errors, [], `[${label}] unexpected errors:\n${errors.join("\n")}`);
  await ctx.close();
  console.log(`E2E ${label}: OK`);
}

const { server, url } = await startStaticServer();
let browser;
try {
  browser = await chromium.launch();
  await runViewportChecks(browser, url, { width: 1280, height: 800 }, "Desktop 1280x800");
  await runViewportChecks(browser, url, { width: 360, height: 800 }, "Mobile 360x800");
} finally {
  if (browser) await browser.close();
  server.close();
}
