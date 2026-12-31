import {
  formatInt,
  formatDec,
  escapeHtml,
  isValidCalendarDate,
  addDaysYmd,
  diffDaysYmd,
  getTodayYmd
} from "./utils.js";
import { computeTargets, getProfileLeanKg, getProfileMusclePct, getChartMetricValue } from "./calculator.js";

export const CHART_METRICS = {
  weight: { label: "Poids", unit: "kg", axis: "kg", color: "var(--accent)" },
  fat:    { label: "MG", unit: "%", axis: "pct", color: "var(--fat)" },
  muscle: { label: "Muscle", unit: "%", axis: "pct", color: "var(--protein)" },
  lean:   { label: "Masse maigre", unit: "kg", axis: "kg", color: "var(--carb)" }
};

export const CHART_METRIC_ORDER = ["weight", "fat", "muscle", "lean"];

function renderChartLegend(legendEl, activeKeys, allSeries, selectedMetrics, profileLeanKg, profileMusclePct) {
  const items = activeKeys.map(k => {
    const meta = CHART_METRICS[k];
    const vals = allSeries.map(m => getChartMetricValue(m, k)).filter(v => v > 0);
    const latest = vals.length ? `${formatDec(vals[vals.length - 1], 1)} ${meta.unit}` : "—";
    return `<span class="legend-item"><span class="legend-swatch" style="background:${meta.color}"></span><span><strong>${escapeHtml(meta.label)}</strong> : <span class="nums">${escapeHtml(latest)}</span></span></span>`;
  });
  if (selectedMetrics.has("lean") && profileLeanKg !== null) {
    items.push(`<span class="legend-item"><span class="nums">Réf. LBM : ${escapeHtml(formatDec(profileLeanKg, 1))} kg</span></span>`);
  }
  if (selectedMetrics.has("muscle") && profileMusclePct !== null) {
    items.push(`<span class="legend-item"><span class="nums">Réf. Muscle : ${escapeHtml(formatDec(profileMusclePct, 1))} %</span></span>`);
  }
  legendEl.innerHTML = items.join("");
}

const chartControllers = new WeakMap();
const READOUT_THROTTLE_MS = 80;

function clearChartControllerState(svgEl, readoutEl, emptyMsg) {
  const state = chartControllers.get(svgEl);
  if (state) {
    if (state.announceTimer) {
      clearTimeout(state.announceTimer);
      state.announceTimer = null;
    }
    state.seriesList = [];
    state.activeSeriesIdx = 0;
    state.activePointIdx = 0;
    state.lastHoverEl = null;
    state.readoutEl = readoutEl || state.readoutEl || null;
  }
  if (readoutEl) {
    readoutEl.textContent = emptyMsg || "";
  }
}

function setChartReadout(state, text, immediate = false) {
  if (!state || !state.readoutEl) return;
  const nextText = text || "";
  const now = Date.now();
  if (state.announceTimer) {
    clearTimeout(state.announceTimer);
    state.announceTimer = null;
  }
  if (immediate || now - state.lastAnnounceAt >= READOUT_THROTTLE_MS) {
    state.readoutEl.textContent = nextText;
    state.lastAnnounceAt = now;
    return;
  }
  const delay = Math.max(16, READOUT_THROTTLE_MS - (now - state.lastAnnounceAt));
  state.announceTimer = setTimeout(() => {
    state.announceTimer = null;
    if (state.readoutEl) {
      state.readoutEl.textContent = nextText;
      state.lastAnnounceAt = Date.now();
    }
  }, delay);
}

function applyRovingTabindex(state, seriesIdx, pointIdx) {
  if (!state.seriesList.length) return null;
  const sIdx = Math.max(0, Math.min(state.seriesList.length - 1, seriesIdx));
  const series = state.seriesList[sIdx] || [];
  if (!series.length) return null;
  const pIdx = Math.max(0, Math.min(series.length - 1, pointIdx));

  state.seriesList.forEach((pts, si) => {
    pts.forEach((el, pi) => {
      const isActive = si === sIdx && pi === pIdx;
      el.setAttribute("tabindex", isActive ? "0" : "-1");
      el.classList.toggle("is-active", isActive);
    });
  });
  state.activeSeriesIdx = sIdx;
  state.activePointIdx = pIdx;
  return series[pIdx];
}

function syncChartController(svgEl, { readoutEl = null, defaultSeriesIdx = 0, defaultPointIdx = 0 } = {}) {
  const pointEls = Array.from(svgEl.querySelectorAll(".chart-point"));
  const grouped = new Map();
  pointEls.forEach(el => {
    const sIdx = Number(el.dataset.chartSeries || 0);
    if (!grouped.has(sIdx)) grouped.set(sIdx, []);
    grouped.get(sIdx).push(el);
  });
  const seriesList = Array.from(grouped.keys())
    .sort((a, b) => a - b)
    .map(k => grouped.get(k))
    .filter(arr => arr.length > 0);

  let state = chartControllers.get(svgEl);
  if (!state) {
    state = {
      seriesList: [],
      activeSeriesIdx: 0,
      activePointIdx: 0,
      readoutEl: null,
      lastAnnounceAt: 0,
      announceTimer: null,
      lastHoverEl: null
    };
    chartControllers.set(svgEl, state);

    svgEl.addEventListener("keydown", (e) => {
      const curEl = e.target.closest(".chart-point");
      if (!curEl || !svgEl.contains(curEl) || !state.seriesList.length) return;
      const sIdx = Number(curEl.dataset.chartSeries || 0);
      const curSeries = state.seriesList[sIdx];
      if (!curSeries || !curSeries.length) return;
      const pIdx = Math.max(0, curSeries.indexOf(curEl));

      let nextSeriesIdx = sIdx;
      let nextPointIdx = pIdx;
      if (e.key === "ArrowRight") {
        nextPointIdx = Math.min(curSeries.length - 1, pIdx + 1);
      } else if (e.key === "ArrowLeft") {
        nextPointIdx = Math.max(0, pIdx - 1);
      } else if (e.key === "Home") {
        nextPointIdx = 0;
      } else if (e.key === "End") {
        nextPointIdx = curSeries.length - 1;
      } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && state.seriesList.length > 1) {
        const delta = e.key === "ArrowDown" ? 1 : -1;
        nextSeriesIdx = (sIdx + delta + state.seriesList.length) % state.seriesList.length;
        const targetSeries = state.seriesList[nextSeriesIdx];
        const curDate = curEl.dataset.chartDate || "";
        const matchedIdx = curDate ? targetSeries.findIndex(el => el.dataset.chartDate === curDate) : -1;
        nextPointIdx = matchedIdx >= 0 ? matchedIdx : Math.min(pIdx, targetSeries.length - 1);
      } else {
        return;
      }

      e.preventDefault();
      const targetEl = applyRovingTabindex(state, nextSeriesIdx, nextPointIdx);
      if (targetEl) {
        targetEl.focus({ preventScroll: false });
        if (typeof targetEl.scrollIntoView === "function") {
          targetEl.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
        setChartReadout(state, targetEl.dataset.readout || "", false);
      }
    });

    svgEl.addEventListener("focusin", (e) => {
      const pt = e.target.closest(".chart-point");
      if (!pt || !svgEl.contains(pt) || !state.seriesList.length) return;
      const sIdx = Number(pt.dataset.chartSeries || 0);
      const series = state.seriesList[sIdx] || [];
      const pIdx = series.indexOf(pt);
      if (pIdx >= 0) {
        applyRovingTabindex(state, sIdx, pIdx);
        if (typeof pt.scrollIntoView === "function") {
          pt.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
        const fromOutside = !e.relatedTarget || !svgEl.contains(e.relatedTarget);
        setChartReadout(state, pt.dataset.readout || "", fromOutside);
      }
    });

    svgEl.addEventListener("pointerover", (e) => {
      const pt = e.target.closest(".chart-point");
      if (!pt || !svgEl.contains(pt) || pt === state.lastHoverEl) return;
      state.lastHoverEl = pt;
      setChartReadout(state, pt.dataset.readout || "", true);
    });

    svgEl.addEventListener("pointerleave", () => {
      state.lastHoverEl = null;
    });

    svgEl.addEventListener("click", (e) => {
      const pt = e.target.closest(".chart-point");
      if (!pt || !svgEl.contains(pt) || !state.seriesList.length) return;
      const sIdx = Number(pt.dataset.chartSeries || 0);
      const series = state.seriesList[sIdx] || [];
      const pIdx = series.indexOf(pt);
      if (pIdx >= 0) {
        applyRovingTabindex(state, sIdx, pIdx);
        setChartReadout(state, pt.dataset.readout || "", true);
      }
    });
  }

  state.seriesList = seriesList;
  state.readoutEl = readoutEl;
  state.lastHoverEl = null;
  if (!seriesList.length) {
    if (readoutEl) readoutEl.textContent = "";
    return;
  }

  const activeEl = applyRovingTabindex(state, defaultSeriesIdx, defaultPointIdx);
  if (readoutEl && activeEl) {
    readoutEl.textContent = activeEl.dataset.readout || "";
  }
}

function renderEmptySvg(svgEl, lines, { readoutEl = null, title = "" } = {}) {
  const emptyMsg = lines.join(" ");
  svgEl.classList.add("is-empty");
  svgEl.setAttribute("viewBox", "0 0 360 110");
  svgEl.setAttribute("aria-label", title ? `${title} : ${emptyMsg}` : emptyMsg);
  const startY = lines.length === 1 ? 58 : 48;
  const tspans = lines.map((line, idx) =>
    `<tspan x="180" y="${startY + idx * 18}">${escapeHtml(line)}</tspan>`
  ).join("");
  svgEl.innerHTML = `<text aria-hidden="true" text-anchor="middle" font-size="13" fill="currentColor" opacity="0.68">${tspans}</text>`;
  clearChartControllerState(svgEl, readoutEl, emptyMsg);
}

export function renderWeightChart({ svgEl, legendEl, readoutEl = null, measures, profile, selectedMetrics }) {
  const activeKeys = CHART_METRIC_ORDER.filter(k => selectedMetrics.has(k));
  const allSeries = [...measures].sort((a, b) => a.date.localeCompare(b.date));
  const series = allSeries.filter(m => activeKeys.some(k => getChartMetricValue(m, k) > 0));
  const profileLeanKg = selectedMetrics.has("lean") ? getProfileLeanKg(profile) : null;
  const profileMusclePct = selectedMetrics.has("muscle") ? getProfileMusclePct(profile) : null;

  renderChartLegend(legendEl, activeKeys, allSeries, selectedMetrics, profileLeanKg, profileMusclePct);

  if (!series.length) {
    if (activeKeys.length === 1 && activeKeys[0] === "lean") {
      const lines = ["Renseignez la masse maigre (kg) ou la MG (%)", "dans vos pesées pour afficher la courbe."];
      if (profileLeanKg !== null) {
        lines.push(`(Réf. profil : ${formatDec(profileLeanKg, 1)} kg)`);
      }
      renderEmptySvg(svgEl, lines, { readoutEl, title: "Graphique d'évolution des mesures" });
      return;
    }
    if (activeKeys.length === 1 && activeKeys[0] === "muscle") {
      const lines = ["Renseignez la masse musculaire (%)", "dans vos pesées pour afficher la courbe."];
      if (profileMusclePct !== null) {
        lines.push(`(Réf. profil : ${formatDec(profileMusclePct, 1)} %)`);
      }
      renderEmptySvg(svgEl, lines, { readoutEl, title: "Graphique d'évolution des mesures" });
      return;
    }
    const lines = allSeries.length
      ? ["Aucune donnée renseignée pour", "les courbes sélectionnées."]
      : ["Ajoutez une mesure pour afficher", "la courbe d'évolution."];
    renderEmptySvg(svgEl, lines, { readoutEl, title: "Graphique d'évolution des mesures" });
    return;
  }
  svgEl.classList.remove("is-empty");
  svgEl.setAttribute("viewBox", "0 0 640 230");

  const kgKeys = activeKeys.filter(k => CHART_METRICS[k].axis === "kg");
  const pctKeys = activeKeys.filter(k => CHART_METRICS[k].axis === "pct");
  const kgVals = kgKeys.flatMap(k => series.map(m => getChartMetricValue(m, k)).filter(v => v > 0));
  const pctVals = pctKeys.flatMap(k => series.map(m => getChartMetricValue(m, k)).filter(v => v > 0));

  const hasKg = kgVals.length > 0;
  const hasPct = pctVals.length > 0;
  const dualAxis = hasKg && hasPct;

  const leftX = 52;
  const rightX = dualAxis ? 588 : 596;
  const topY = 36;
  const bottomY = 184;
  const plotH = bottomY - topY;
  const xFor = i => series.length === 1 ? (leftX + rightX) / 2 : leftX + i * ((rightX - leftX) / (series.length - 1));

  let minKg = 0;
  let maxKg = 2;
  let spanKg = 2;
  const hasTarget = selectedMetrics.has("weight") && hasKg && typeof profile.targetWeightKg === "number" && profile.targetWeightKg > 0;
  const hasLeanRef = selectedMetrics.has("lean") && hasKg && profileLeanKg !== null;
  if (hasKg) {
    minKg = Math.floor(Math.min(...kgVals) - 1);
    maxKg = Math.ceil(Math.max(...kgVals) + 1);
    if (hasTarget) {
      minKg = Math.floor(Math.min(minKg, profile.targetWeightKg - 1));
      maxKg = Math.ceil(Math.max(maxKg, profile.targetWeightKg + 1));
    }
    if (hasLeanRef) {
      minKg = Math.floor(Math.min(minKg, profileLeanKg - 1));
      maxKg = Math.ceil(Math.max(maxKg, profileLeanKg + 1));
    }
    spanKg = Math.max(2, maxKg - minKg);
  }

  let minPct = 0;
  let maxPct = 2;
  let spanPct = 2;
  const hasMuscleRef = selectedMetrics.has("muscle") && hasPct && profileMusclePct !== null;
  if (hasPct) {
    minPct = Math.floor(Math.min(...pctVals) - 1);
    maxPct = Math.ceil(Math.max(...pctVals) + 1);
    if (hasMuscleRef) {
      minPct = Math.floor(Math.min(minPct, profileMusclePct - 1));
      maxPct = Math.ceil(Math.max(maxPct, profileMusclePct + 1));
    }
    spanPct = Math.max(2, maxPct - minPct);
  }

  const yKg = v => bottomY - ((v - minKg) / spanKg) * plotH;
  const yPct = v => bottomY - ((v - minPct) / spanPct) * plotH;

  let grid = `<text x="8" y="22" font-size="10.5" fill="currentColor" opacity="0.65">${hasKg ? "kg" : "%"}</text>`;
  if (dualAxis) {
    grid += `<text x="632" y="22" text-anchor="end" font-size="10.5" fill="currentColor" opacity="0.65">%</text>`;
  }
  for (let k = 0; k <= 3; k++) {
    const y = bottomY - (plotH * k) / 3;
    grid += `<line x1="${leftX}" y1="${y}" x2="${rightX}" y2="${y}" stroke="currentColor" opacity="0.12" />`;
    if (hasKg) {
      const valKg = minKg + (spanKg * k) / 3;
      grid += `<text x="8" y="${y + 4}" font-size="11" fill="currentColor" opacity="0.65">${valKg.toFixed(1)}</text>`;
      if (dualAxis) {
        const valPct = minPct + (spanPct * k) / 3;
        grid += `<text x="632" y="${y + 4}" text-anchor="end" font-size="11" fill="currentColor" opacity="0.65">${valPct.toFixed(1)}</text>`;
      }
    } else {
      const valPct = minPct + (spanPct * k) / 3;
      grid += `<text x="8" y="${y + 4}" font-size="11" fill="currentColor" opacity="0.65">${valPct.toFixed(1)}</text>`;
    }
  }

  if (hasTarget) {
    const yGoal = yKg(profile.targetWeightKg);
    const goalLabel = `Obj. ${formatDec(profile.targetWeightKg, 1)} kg`;
    grid += `<line x1="${leftX}" y1="${yGoal}" x2="${rightX}" y2="${yGoal}" stroke="var(--accent)" stroke-dasharray="5,5" stroke-width="1.4" opacity="0.85" />
             <text x="${rightX - 2}" y="${Math.max(14, yGoal - 5)}" text-anchor="end" font-size="10.5" fill="var(--accent)">${escapeHtml(goalLabel)}</text>`;
  }
  if (hasLeanRef) {
    const yRef = yKg(profileLeanKg);
    const refLabel = `Réf. LBM ${formatDec(profileLeanKg, 1)} kg`;
    grid += `<line x1="${leftX}" y1="${yRef}" x2="${rightX}" y2="${yRef}" stroke="var(--carb)" stroke-dasharray="4,4" stroke-width="1.4" opacity="0.85" />
             <text x="${leftX + 4}" y="${Math.max(14, yRef - 5)}" text-anchor="start" font-size="10.5" fill="var(--carb)">${escapeHtml(refLabel)}</text>`;
  }
  if (hasMuscleRef) {
    const yMusRef = yPct(profileMusclePct);
    const musLabel = `Réf. Muscle ${formatDec(profileMusclePct, 1)} %`;
    grid += `<line x1="${leftX}" y1="${yMusRef}" x2="${rightX}" y2="${yMusRef}" stroke="var(--protein)" stroke-dasharray="4,4" stroke-width="1.4" opacity="0.85" />
             <text x="${dualAxis ? rightX - 4 : leftX + 4}" y="${Math.max(14, yMusRef - 5)}" text-anchor="${dualAxis ? "end" : "start"}" font-size="10.5" fill="var(--protein)">${escapeHtml(musLabel)}</text>`;
  }

  let polylinesSvg = "";
  let pointsSvg = "";
  const plottedKeys = [];
  let firstSeriesLen = 0;

  activeKeys.forEach(key => {
    const meta = CHART_METRICS[key];
    const yFn = meta.axis === "kg" ? yKg : yPct;
    const segments = [];
    let currentSeg = [];
    const allPts = [];
    series.forEach((m, i) => {
      const v = getChartMetricValue(m, key);
      if (v > 0) {
        const pt = { x: xFor(i), y: yFn(v), date: m.date, val: v };
        currentSeg.push(pt);
        allPts.push(pt);
      } else if (currentSeg.length) {
        segments.push(currentSeg);
        currentSeg = [];
      }
    });
    if (currentSeg.length) segments.push(currentSeg);
    segments.forEach(seg => {
      if (seg.length > 1) {
        polylinesSvg += `<polyline fill="none" stroke="${meta.color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" points="${seg.map(p => `${p.x},${p.y}`).join(" ")}" />`;
      }
    });
    if (allPts.length) {
      const sIdx = plottedKeys.length;
      plottedKeys.push(key);
      if (sIdx === 0) firstSeriesLen = allPts.length;
      pointsSvg += allPts.map((p, ptIdx) => {
        const label = `${p.date} · ${meta.label} : ${formatDec(p.val, 1)} ${meta.unit}`;
        return `<g class="chart-point chart-metric-point" role="graphics-symbol" tabindex="-1" data-chart-series="${sIdx}" data-chart-index="${ptIdx}" data-chart-date="${escapeHtml(p.date)}" data-metric="${escapeHtml(key)}" data-readout="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"><title>${escapeHtml(label)}</title><circle class="chart-focus-ring" cx="${p.x}" cy="${p.y}" r="9" fill="transparent" /><circle class="chart-dot" cx="${p.x}" cy="${p.y}" r="4" fill="${meta.color}" /></g>`;
      }).join("");
    }
  });

  const labelIndices = series.length <= 5
    ? series.map((_, i) => i)
    : [0, Math.floor((series.length - 1) / 2), series.length - 1];
  const dateLabels = labelIndices.map(i =>
    `<text x="${xFor(i)}" y="210" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.65">${escapeHtml(series[i].date)}</text>`
  ).join("");

  const metricNames = plottedKeys.map(k => CHART_METRICS[k].label).join(", ");
  const navHint = plottedKeys.length > 1
    ? "Utilisez les flèches gauche et droite pour parcourir les dates, haut et bas pour changer de courbe."
    : "Utilisez les flèches gauche et droite pour parcourir les points.";
  svgEl.setAttribute("aria-label", `Graphique d'évolution (${metricNames}) : ${series.length} mesures. ${navHint}`);

  svgEl.innerHTML = `<g aria-hidden="true" pointer-events="none">${grid}${polylinesSvg}${dateLabels}</g><g class="chart-points">${pointsSvg}</g>`;
  syncChartController(svgEl, {
    readoutEl,
    defaultSeriesIdx: 0,
    defaultPointIdx: Math.max(0, firstSeriesLen - 1)
  });
}

export function renderCalorieReport({
  splitWrapEl,
  statsEl,
  legendEl,
  svgEl,
  readoutEl = null,
  meals,
  profile,
  dayType,
  metaPhase,
  selectedDate,
  range
}) {
  const calc = computeTargets(profile, metaPhase);
  const activeTarget = calc ? (calc[dayType] || calc.avg) : null;
  const selYmd = isValidCalendarDate(selectedDate) ? selectedDate : getTodayYmd();
  const dayMeals = meals.filter(m => (m.date || getTodayYmd()) === selYmd);
  const planKcal = dayMeals.filter(m => m.source === "plan").reduce((s, m) => s + m.kcal, 0);
  const extraKcal = dayMeals.filter(m => m.source !== "plan").reduce((s, m) => s + m.kcal, 0);
  const totalKcal = planKcal + extraKcal;
  const totalP = dayMeals.reduce((s, m) => s + (m.p || 0), 0);
  const totalL = dayMeals.reduce((s, m) => s + (m.l || 0), 0);
  const totalG = dayMeals.reduce((s, m) => s + (m.g || 0), 0);

  const targetKcal = activeTarget ? activeTarget.kcal : 0;
  const denom = targetKcal > 0 ? Math.max(targetKcal, totalKcal) : Math.max(1, totalKcal);
  const planPct = totalKcal > 0 ? (planKcal / denom) * 100 : 0;
  const extraPct = totalKcal > 0 ? (extraKcal / denom) * 100 : 0;

  let gapHtml = "";
  if (activeTarget) {
    const diff = Math.round(totalKcal - targetKcal);
    const gapTxt = diff === 0
      ? "sur la cible"
      : (diff > 0 ? `+${formatInt(diff)} kcal au-dessus` : `-${formatInt(Math.abs(diff))} kcal restants`);
    gapHtml = ` · Cible <strong>${formatInt(targetKcal)} kcal</strong> (${escapeHtml(gapTxt)})`;
  }

  const macroBar = (label, val, target, colorVar) => {
    const pct = target > 0 ? Math.min(100, (val / target) * 100) : 0;
    const tTxt = target > 0 ? ` / ${Math.round(target)} g` : "";
    return `<div class="macro-mini-box">
      <div class="macro-mini-head"><strong>${escapeHtml(label)}</strong><span class="nums">${Math.round(val)} g${escapeHtml(tTxt)}</span></div>
      <div class="bar-sm"><span style="width:${pct.toFixed(1)}%;background:${colorVar};"></span></div>
    </div>`;
  };

  const macroGridHtml = `<div class="macro-mini-grid">
    ${macroBar("Protéines", totalP, activeTarget ? activeTarget.p : 0, "var(--protein)")}
    ${macroBar("Lipides", totalL, activeTarget ? activeTarget.l : 0, "var(--fat)")}
    ${macroBar("Glucides", totalG, activeTarget ? activeTarget.g : 0, "var(--carb)")}
  </div>`;

  splitWrapEl.innerHTML =
    `<div class="muted nums">Date <strong>${escapeHtml(selYmd)}</strong> : <strong>${formatInt(totalKcal)} kcal</strong> (Plan : <span style="color:var(--accent);font-weight:600;">${formatInt(planKcal)}</span> · Hors repas : <span style="color:var(--fat);font-weight:600;">${formatInt(extraKcal)}</span>)${gapHtml}</div>
    <div class="stacked-bar" aria-label="Répartition Plan versus Hors repas">
      <span style="width:${planPct.toFixed(1)}%;background:var(--accent);" title="Plan : ${formatInt(planKcal)} kcal"></span>
      <span style="width:${extraPct.toFixed(1)}%;background:var(--fat);" title="Hors repas : ${formatInt(extraKcal)} kcal"></span>
    </div>
    ${macroGridHtml}`;

  const byDate = new Map();
  meals.forEach(m => {
    const d = isValidCalendarDate(m.date) ? m.date : getTodayYmd();
    const prev = byDate.get(d) || { date: d, plan: 0, extra: 0, p: 0, hasLogs: true };
    if (m.source === "plan") prev.plan += m.kcal;
    else prev.extra += m.kcal;
    prev.p += Number(m.p || 0);
    prev.hasLogs = true;
    byDate.set(d, prev);
  });
  const allSortedDates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));

  let days = [];
  if (range === "all") {
    if (allSortedDates.length) {
      const firstD = allSortedDates[0];
      const lastD = allSortedDates[allSortedDates.length - 1];
      const span = diffDaysYmd(firstD, lastD);
      if (span >= 0 && span <= 45) {
        for (let k = 0; k <= span; k++) {
          const dt = addDaysYmd(firstD, k);
          days.push(byDate.get(dt) || { date: dt, plan: 0, extra: 0, p: 0, hasLogs: false });
        }
      } else {
        days = allSortedDates.map(dt => byDate.get(dt));
      }
    }
  } else {
    const winLen = range === "7d" ? 7 : (range === "14d" ? 14 : 30);
    for (let k = winLen - 1; k >= 0; k--) {
      const dt = addDaysYmd(selYmd, -k);
      days.push(byDate.get(dt) || { date: dt, plan: 0, extra: 0, p: 0, hasLogs: false });
    }
  }

  const loggedDays = days.filter(d => d.hasLogs);
  const sumPlan = loggedDays.reduce((s, d) => s + d.plan, 0);
  const sumExtra = loggedDays.reduce((s, d) => s + d.extra, 0);
  const sumKcal = sumPlan + sumExtra;
  const sumP = loggedDays.reduce((s, d) => s + d.p, 0);
  const avgKcal = loggedDays.length ? Math.round(sumKcal / loggedDays.length) : 0;
  const avgP = loggedDays.length ? Math.round(sumP / loggedDays.length) : 0;
  const planShare = sumKcal > 0 ? Math.round((sumPlan / sumKcal) * 100) : null;
  const avgGapSub = (loggedDays.length && targetKcal > 0)
    ? (() => {
        const diff = avgKcal - Math.round(targetKcal);
        return diff === 0 ? "sur la cible" : (diff > 0 ? `+${formatInt(diff)} vs cible` : `-${formatInt(Math.abs(diff))} vs cible`);
      })()
    : (loggedDays.length ? "moy. sur jours loggés" : "aucune donnée");

  if (statsEl) {
    statsEl.innerHTML = `
      <div class="stat-box">
        <div class="muted">Moyenne / j loggé</div>
        <div class="kpi-sm nums">${loggedDays.length ? formatInt(avgKcal) + " kcal" : "—"}</div>
        <div class="muted nums">${escapeHtml(avgGapSub)}</div>
      </div>
      <div class="stat-box">
        <div class="muted">Jours suivis</div>
        <div class="kpi-sm nums">${range === "all" ? `${loggedDays.length} j` : `${loggedDays.length} / ${days.length} j`}</div>
        <div class="muted">${range === "all" ? "historique complet" : `période de ${days.length} j`}</div>
      </div>
      <div class="stat-box">
        <div class="muted">Adhésion au Plan</div>
        <div class="kpi-sm nums">${planShare !== null ? `${planShare} %` : "—"}</div>
        <div class="muted nums">${planShare !== null ? `${planShare}% Plan · ${100 - planShare}% Hors repas` : "aucune calorie"}</div>
      </div>
      <div class="stat-box">
        <div class="muted">Protéines moy.</div>
        <div class="kpi-sm nums">${loggedDays.length ? `${avgP} g/j` : "—"}</div>
        <div class="muted">${activeTarget ? `cible ${activeTarget.p} g/j` : "profil non configuré"}</div>
      </div>
    `;
  }

  const legendItems = [
    `<span class="legend-item"><span class="legend-swatch" style="background:var(--accent)"></span><span>Repas du plan</span></span>`,
    `<span class="legend-item"><span class="legend-swatch" style="background:var(--fat)"></span><span>Hors repas / écarts</span></span>`
  ];
  if (loggedDays.length >= 2) {
    legendItems.push(`<span class="legend-item"><span class="legend-swatch" style="background:var(--carb)"></span><span>Moy. mobile 7 j</span></span>`);
  }
  if (targetKcal > 0) {
    legendItems.push(`<span class="legend-item"><span class="nums" style="color:var(--danger);font-weight:600;">-- Cible ${formatInt(targetKcal)} kcal</span></span>`);
  }
  legendEl.innerHTML = legendItems.join("");

  if (!allSortedDates.length) {
    renderEmptySvg(svgEl, ["Enregistrez un repas pour afficher", "le rapport graphique des apports."], {
      readoutEl,
      title: "Rapport graphique des apports caloriques"
    });
    return;
  }
  if (!loggedDays.length) {
    renderEmptySvg(svgEl, ["Aucun repas enregistré sur cette période.", "Changez le filtre de temps ou la date."], {
      readoutEl,
      title: "Rapport graphique des apports caloriques"
    });
    return;
  }
  svgEl.classList.remove("is-empty");
  svgEl.setAttribute("viewBox", "0 0 640 230");

  const maxDay = Math.max(...days.map(d => d.plan + d.extra), 0);
  const rawMax = Math.max(maxDay, targetKcal, 500);
  const yMax = Math.ceil((rawMax * 1.15) / 250) * 250;

  const leftX = 56;
  const rightX = 618;
  const topY = 34;
  const bottomY = 186;
  const plotW = rightX - leftX;
  const plotH = bottomY - topY;
  const yFor = val => bottomY - (Math.max(0, val) / yMax) * plotH;

  let grid = `<text x="8" y="18" font-size="10.5" fill="currentColor" opacity="0.65">kcal</text>`;
  for (let k = 0; k <= 4; k++) {
    const val = (yMax * k) / 4;
    const y = yFor(val);
    grid += `<line x1="${leftX}" y1="${y}" x2="${rightX}" y2="${y}" stroke="currentColor" opacity="0.12" />`;
    grid += `<text x="8" y="${y + 4}" font-size="10.5" fill="currentColor" opacity="0.65">${formatInt(val)}</text>`;
  }

  const slotW = plotW / days.length;
  const barW = Math.min(44, Math.max(4, slotW * 0.65));
  const labelStep = days.length > 14 ? Math.max(2, Math.ceil((days.length - 1) / 5)) : 2;
  const selIdx = days.findIndex(d => d.date === selYmd);
  const rollingPts = [];
  let staticLabels = "";

  const bars = days.map((d, i) => {
    const cx = leftX + slotW * i + slotW / 2;
    const x = cx - barW / 2;
    const total = d.plan + d.extra;
    const planH = (d.plan / yMax) * plotH;
    const extraH = (d.extra / yMax) * plotH;
    const yPlan = bottomY - planH;
    const yExtra = yPlan - extraH;
    const isSel = d.date === selYmd;
    const dm = `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`;

    let rollTxt = "";
    if (d.hasLogs) {
      const winStart = addDaysYmd(d.date, -6);
      const winVals = [];
      byDate.forEach((entry, dt) => {
        if (dt >= winStart && dt <= d.date) winVals.push(entry.plan + entry.extra);
      });
      const rollAvg = winVals.reduce((s, v) => s + v, 0) / Math.max(1, winVals.length);
      rollingPts.push({ cx, y: yFor(rollAvg), date: d.date, val: Math.round(rollAvg), count: winVals.length });
      if (winVals.length >= 2) {
        rollTxt = ` · Moy. 7 j : ${formatInt(Math.round(rollAvg))} kcal`;
      }
    }

    const tip = d.hasLogs
      ? `${d.date} · Apports caloriques : ${formatInt(total)} kcal (Plan ${formatInt(d.plan)} / Hors repas ${formatInt(d.extra)})${rollTxt}`
      : `${d.date} · Apports caloriques : aucun repas enregistré`;
    const selBg = isSel ? `<rect x="${x - 3}" y="${topY - 6}" width="${barW + 6}" height="${plotH + 10}" rx="5" fill="currentColor" opacity="0.07" />` : "";
    const focusBox = `<rect class="chart-focus-box" x="${x - 3}" y="${topY - 4}" width="${barW + 6}" height="${plotH + 8}" rx="5" fill="transparent" />`;
    const rectPlan = d.plan > 0 ? `<rect x="${x}" y="${yPlan}" width="${barW}" height="${Math.max(1, planH)}" fill="var(--accent)" rx="${d.extra > 0 ? 0 : Math.min(4, barW / 3)}" />` : "";
    const rectExtra = d.extra > 0 ? `<rect x="${x}" y="${yExtra}" width="${barW}" height="${Math.max(1, extraH)}" fill="var(--fat)" rx="${Math.min(4, barW / 3)}" />` : "";
    const emptyTick = !d.hasLogs ? `<circle cx="${cx}" cy="${bottomY - 2}" r="1.8" fill="currentColor" opacity="0.22" />` : "";

    const showKcalLbl = d.hasLogs && (days.length <= 7 || isSel);
    const topLabelY = Math.max(26, yExtra - 5);
    const totalLbl = showKcalLbl
      ? `<text x="${cx}" y="${topLabelY}" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.85">${formatInt(total)}</text>`
      : "";

    let showDateLbl = false;
    if (days.length <= 7) {
      showDateLbl = true;
    } else if (isSel) {
      showDateLbl = true;
    } else {
      const nearSel = selIdx >= 0 && Math.abs(i - selIdx) === 1;
      const beforeLast = i === days.length - 2;
      if (!nearSel && !beforeLast) {
        if (days.length <= 14) showDateLbl = (i % 2 === 0 || i === days.length - 1);
        else showDateLbl = (i === 0 || i === days.length - 1 || i % labelStep === 0);
      }
    }

    const dateLbl = showDateLbl
      ? `<text x="${cx}" y="208" text-anchor="middle" font-size="9.5" font-weight="${isSel ? "700" : "400"}" fill="currentColor" opacity="${isSel ? "1" : "0.68"}">${escapeHtml(dm)}</text>`
      : "";
    staticLabels += `${totalLbl}${dateLbl}`;

    return `<g class="chart-point chart-day-point" role="graphics-symbol" tabindex="-1" data-chart-series="0" data-chart-index="${i}" data-chart-date="${escapeHtml(d.date)}" data-readout="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}"><title>${escapeHtml(tip)}</title>${selBg}${focusBox}${rectPlan}${rectExtra}${emptyTick}</g>`;
  }).join("");

  let trendSvg = "";
  if (rollingPts.length >= 2) {
    trendSvg = `<polyline fill="none" stroke="var(--carb)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${rollingPts.map(pt => `${pt.cx},${pt.y}`).join(" ")}" />` +
      rollingPts.map(pt => `<circle cx="${pt.cx}" cy="${pt.y}" r="3.2" fill="var(--carb)" />`).join("");
  }

  let targetLine = "";
  if (targetKcal > 0) {
    const yt = yFor(targetKcal);
    targetLine = `<line x1="${leftX}" y1="${yt}" x2="${rightX}" y2="${yt}" stroke="var(--danger)" stroke-dasharray="5,5" stroke-width="1.6" />
                  <text x="${rightX}" y="18" text-anchor="end" font-size="10.5" font-weight="600" fill="var(--danger)">Cible ${formatInt(targetKcal)} kcal</text>`;
  }

  svgEl.setAttribute(
    "aria-label",
    `Rapport graphique des apports caloriques : ${days.length} jours affichés, ${loggedDays.length} jours renseignés. Utilisez les flèches gauche et droite pour parcourir les jours.`
  );
  svgEl.innerHTML = `<g aria-hidden="true" pointer-events="none">${grid}</g><g class="chart-points">${bars}</g><g aria-hidden="true" pointer-events="none">${staticLabels}${targetLine}${trendSvg}</g>`;
  syncChartController(svgEl, {
    readoutEl,
    defaultSeriesIdx: 0,
    defaultPointIdx: selIdx >= 0 ? selIdx : Math.max(0, days.length - 1)
  });
}
