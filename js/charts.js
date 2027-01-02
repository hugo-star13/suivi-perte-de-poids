import {
  formatInt,
  formatDec,
  escapeHtml,
  isValidCalendarDate,
  addDaysYmd,
  diffDaysYmd,
  getTodayYmd
} from "./utils.js";
import {
  computeTargets,
  getTargetForDate,
  computeWeightTrendSeries,
  getProfileLeanKg,
  getProfileMusclePct,
  getChartMetricValue
} from "./calculator.js";

export const CHART_METRICS = {
  weight: { label: "Poids", unit: "kg", axis: "kg", color: "var(--accent)" },
  fat:    { label: "MG", unit: "%", axis: "pct", color: "var(--fat)" },
  muscle: { label: "Muscle", unit: "%", axis: "pct", color: "var(--protein)" },
  lean:   { label: "Masse maigre", unit: "kg", axis: "kg", color: "var(--carb)" }
};

const CHART_METRIC_ORDER = ["weight", "fat", "muscle", "lean"];
export const MAX_CALORIE_CHART_BARS = 180;

function ymdToEpochDay(ymd) {
  const [y, mo, d] = ymd.split("-").map(Number);
  return Math.floor(Date.UTC(y, mo - 1, d) / 86400000);
}

const WEIGHT_RANGE_DAYS = {
  "7d": 7,
  "14d": 14,
  "30d": 30
};

function renderChartLegend(legendEl, activeKeys, visibleSeries, visibleTrendSeries, selectedMetrics, profileLeanKg, profileMusclePct) {
  const items = [];
  activeKeys.forEach(k => {
    const meta = CHART_METRICS[k];
    if (k === "weight") {
      const latestTrend = visibleTrendSeries.length
        ? `${formatDec(visibleTrendSeries[visibleTrendSeries.length - 1].trendWeight, 1)} kg`
        : "—";
      const rawVals = visibleSeries.map(m => getChartMetricValue(m, "weight")).filter(v => v > 0);
      const latestRaw = rawVals.length ? `${formatDec(rawVals[rawVals.length - 1], 1)} kg` : "—";
      items.push(
        `<span class="legend-item"><span class="legend-swatch" style="background:${meta.color}"></span><span><strong>Tendance EWMA</strong> : <span class="nums">${escapeHtml(latestTrend)}</span></span></span>`
      );
      items.push(
        `<span class="legend-item"><span class="legend-swatch legend-swatch-muted" style="background:${meta.color}"></span><span>Poids brut : <span class="nums">${escapeHtml(latestRaw)}</span></span></span>`
      );
      return;
    }
    const vals = visibleSeries.map(m => getChartMetricValue(m, k)).filter(v => v > 0);
    const latest = vals.length ? `${formatDec(vals[vals.length - 1], 1)} ${meta.unit}` : "—";
    items.push(
      `<span class="legend-item"><span class="legend-swatch" style="background:${meta.color}"></span><span><strong>${escapeHtml(meta.label)}</strong> : <span class="nums">${escapeHtml(latest)}</span></span></span>`
    );
  });
  if (selectedMetrics.has("lean") && profileLeanKg !== null) {
    items.push(`<span class="legend-item"><span class="nums">Réf. LBM : ${escapeHtml(formatDec(profileLeanKg, 1))} kg</span></span>`);
  }
  if (selectedMetrics.has("muscle") && profileMusclePct !== null) {
    items.push(`<span class="legend-item"><span class="nums">Réf. Muscle : ${escapeHtml(formatDec(profileMusclePct, 1))} %</span></span>`);
  }
  legendEl.innerHTML = items.join("");
}

// Phones get a viewBox as wide as the card, so labels keep their real size instead of being scaled down.
function getChartWidth(svgEl, pointCount) {
  const wrap = typeof svgEl.closest === "function" ? svgEl.closest(".chart-scroll") : null;
  const available = wrap ? wrap.clientWidth : 0;
  const width = available > 0 && available < 520
    ? Math.min(640, Math.max(available, 80 + pointCount * 14))
    : 640;
  if (svgEl.style) svgEl.style.minWidth = width < 640 || available < 520 ? `${width}px` : "";
  return width;
}

function scrollChartTo(svgEl, el) {
  const wrap = typeof svgEl.closest === "function" ? svgEl.closest(".chart-scroll") : null;
  if (!wrap || !el || wrap.scrollWidth <= wrap.clientWidth) return;
  const box = el.getBoundingClientRect();
  const wrapBox = wrap.getBoundingClientRect();
  wrap.scrollLeft += box.left + box.width / 2 - (wrapBox.left + wrapBox.width / 2);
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
  if (!state || (!state.readoutEl && !state.announcerEl)) return;
  const nextText = text || "";
  const now = Date.now();
  if (state.announceTimer) {
    clearTimeout(state.announceTimer);
    state.announceTimer = null;
  }
  const applyText = () => {
    if (state.readoutEl) {
      state.readoutEl.textContent = nextText;
    }
    if (state.announcerEl) {
      state.announcerEl.textContent = nextText;
    }
    state.lastAnnounceAt = Date.now();
  };
  if (immediate || now - state.lastAnnounceAt >= READOUT_THROTTLE_MS) {
    applyText();
    return;
  }
  const delay = Math.max(16, READOUT_THROTTLE_MS - (now - state.lastAnnounceAt));
  state.announceTimer = setTimeout(() => {
    state.announceTimer = null;
    applyText();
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

function syncChartController(svgEl, { readoutEl = null, announcerEl = null, defaultSeriesIdx = 0, defaultPointIdx = 0 } = {}) {
  if (!svgEl || typeof svgEl.querySelectorAll !== "function") {
    if (readoutEl) readoutEl.textContent = "";
    return;
  }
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
      announcerEl: null,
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
        if (targetEl === curEl) {
          setChartReadout(state, targetEl.getAttribute("aria-label") || "", false);
        }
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
        setChartReadout(state, pt.getAttribute("aria-label") || "", fromOutside);
      }
    });

    svgEl.addEventListener("pointerover", (e) => {
      const pt = e.target.closest(".chart-point");
      if (!pt || !svgEl.contains(pt) || pt === state.lastHoverEl) return;
      state.lastHoverEl = pt;
      setChartReadout(state, pt.getAttribute("aria-label") || "", true);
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
        setChartReadout(state, pt.getAttribute("aria-label") || "", true);
      }
    });
  }

  state.seriesList = seriesList;
  state.readoutEl = readoutEl;
  state.announcerEl = announcerEl;
  state.lastHoverEl = null;
  if (!seriesList.length) {
    if (state.announceTimer) {
      clearTimeout(state.announceTimer);
      state.announceTimer = null;
    }
    if (readoutEl) {
      readoutEl.textContent = "";
    }
    return;
  }

  const activeEl = applyRovingTabindex(state, defaultSeriesIdx, defaultPointIdx);
  if (readoutEl && activeEl) {
    readoutEl.textContent = activeEl.getAttribute("aria-label") || "";
  }
  scrollChartTo(svgEl, activeEl);
}

function renderEmptySvg(svgEl, lines, optionsOrPrefix = {}) {
  const opts = typeof optionsOrPrefix === "string"
    ? { title: optionsOrPrefix }
    : (optionsOrPrefix || {});
  const { readoutEl = null, title = "", summaryEl = null } = opts;
  const emptyMsg = lines.join(" ").replace(/\s+/g, " ").trim();
  svgEl.classList.add("is-empty");
  if (svgEl.style) svgEl.style.minWidth = "";
  svgEl.setAttribute("viewBox", "0 0 360 110");
  svgEl.setAttribute("aria-label", title ? `${title} : ${emptyMsg}` : emptyMsg);
  const startY = lines.length === 1 ? 58 : 48;
  const tspans = lines.map((line, idx) =>
    `<tspan x="180" y="${startY + idx * 18}">${escapeHtml(line)}</tspan>`
  ).join("");
  svgEl.innerHTML = `<text aria-hidden="true" text-anchor="middle" font-size="13" fill="currentColor" opacity="0.68">${tspans}</text>`;
  clearChartControllerState(svgEl, readoutEl, emptyMsg);
  if (summaryEl) {
    summaryEl.textContent = emptyMsg;
  }
}

function formatAxisDate(ymd, includeYear = false) {
  const dm = `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
  return includeYear ? `${dm}/${ymd.slice(2, 4)}` : dm;
}

function buildCalendarDateTicks(minDate, maxDate, totalSpanDays, xForDate) {
  const tickCount = Math.min(5, totalSpanDays + 1);
  const rawDates = [];
  for (let k = 0; k < tickCount; k++) {
    const offset = Math.round((totalSpanDays * k) / Math.max(1, tickCount - 1));
    const dt = addDaysYmd(minDate, offset);
    if (!rawDates.length || rawDates[rawDates.length - 1] !== dt) {
      rawDates.push(dt);
    }
  }
  if (rawDates[rawDates.length - 1] !== maxDate) {
    rawDates.push(maxDate);
  }
  const minGapPx = 64;
  const filtered = [];
  const lastX = xForDate(maxDate);
  for (let i = 0; i < rawDates.length; i++) {
    const dt = rawDates[i];
    const x = xForDate(dt);
    if (i === 0) {
      filtered.push({ date: dt, x });
      continue;
    }
    if (i === rawDates.length - 1) {
      if (filtered.length > 1 && x - filtered[filtered.length - 1].x < minGapPx) {
        filtered.pop();
      }
      filtered.push({ date: dt, x });
      continue;
    }
    const prevX = filtered[filtered.length - 1].x;
    if (x - prevX >= minGapPx && lastX - x >= minGapPx) {
      filtered.push({ date: dt, x });
    }
  }
  return filtered;
}

export function renderWeightChart({ svgEl, legendEl, readoutEl = null, announcerEl = null, summaryEl = null, measures, measuresSorted = false, profile, selectedMetrics, range = "all" }) {
  const activeKeys = CHART_METRIC_ORDER.filter(k => selectedMetrics.has(k));
  const filtered = measures.filter(m => m && isValidCalendarDate(m.date));
  const allSeries = measuresSorted
    ? filtered
    : filtered.sort((a, b) => a.date.localeCompare(b.date));

  // Compute EWMA trend over full chronological history BEFORE slicing to the active range
  const fullTrendSeries = computeWeightTrendSeries(allSeries);
  const trendByDate = new Map(fullTrendSeries.map(p => [p.date, p]));

  const winDays = WEIGHT_RANGE_DAYS[range] || null;
  let windowStart = null;
  if (winDays && allSeries.length) {
    const anchorDate = allSeries[allSeries.length - 1].date;
    windowStart = addDaysYmd(anchorDate, -(winDays - 1));
  }

  const windowedSeries = windowStart
    ? allSeries.filter(m => m.date >= windowStart)
    : allSeries;
  const visibleTrendSeries = windowStart
    ? fullTrendSeries.filter(p => p.date >= windowStart)
    : fullTrendSeries;
  const series = windowedSeries.filter(m => activeKeys.some(k => getChartMetricValue(m, k) > 0));
  const profileLeanKg = selectedMetrics.has("lean") ? getProfileLeanKg(profile) : null;
  const profileMusclePct = selectedMetrics.has("muscle") ? getProfileMusclePct(profile) : null;

  renderChartLegend(legendEl, activeKeys, series, visibleTrendSeries, selectedMetrics, profileLeanKg, profileMusclePct);

  if (!series.length) {
    let lines;
    if (activeKeys.length === 1 && activeKeys[0] === "lean") {
      lines = ["Renseignez la masse maigre (kg) ou la MG (%)", "dans vos pesées pour afficher la courbe."];
      if (profileLeanKg !== null) {
        lines.push(`(Réf. profil : ${formatDec(profileLeanKg, 1)} kg)`);
      }
    } else if (activeKeys.length === 1 && activeKeys[0] === "muscle") {
      lines = ["Renseignez la masse musculaire (%)", "dans vos pesées pour afficher la courbe."];
      if (profileMusclePct !== null) {
        lines.push(`(Réf. profil : ${formatDec(profileMusclePct, 1)} %)`);
      }
    } else {
      lines = allSeries.length
        ? (windowStart
          ? ["Aucune mesure sur cette période.", "Élargissez le filtre ou ajoutez une pesée."]
          : ["Aucune donnée renseignée pour", "les courbes sélectionnées."])
        : ["Ajoutez une mesure pour afficher", "la courbe d'évolution."];
    }
    renderEmptySvg(svgEl, lines, { readoutEl, title: "Graphique d'évolution des mesures", summaryEl });
    return;
  }

  const minDate = series[0].date;
  const maxDate = series[series.length - 1].date;
  const totalSpanDays = diffDaysYmd(minDate, maxDate);
  if (totalSpanDays <= 0) {
    const lines = windowStart
      ? ["1 seule date mesurée sur cette période.", "Élargissez le filtre ou ajoutez une pesée."]
      : ["1 seule date mesurée pour le moment.", "Ajoutez une 2e pesée pour tracer la courbe."];
    renderEmptySvg(svgEl, lines, { readoutEl, title: "Graphique d'évolution des mesures", summaryEl });
    return;
  }

  svgEl.classList.remove("is-empty");
  const width = getChartWidth(svgEl, series.length);
  svgEl.setAttribute("viewBox", `0 0 ${width} 230`);

  const kgKeys = activeKeys.filter(k => CHART_METRICS[k].axis === "kg");
  const pctKeys = activeKeys.filter(k => CHART_METRICS[k].axis === "pct");
  const kgVals = kgKeys.flatMap(k => series.map(m => getChartMetricValue(m, k)).filter(v => v > 0));
  if (selectedMetrics.has("weight") && visibleTrendSeries.length) {
    visibleTrendSeries.forEach(p => {
      if (p.date >= minDate && p.date <= maxDate && p.trendWeight > 0) {
        kgVals.push(p.trendWeight);
      }
    });
  }
  const pctVals = pctKeys.flatMap(k => series.map(m => getChartMetricValue(m, k)).filter(v => v > 0));

  const hasKg = kgVals.length > 0;
  const hasPct = pctVals.length > 0;
  const dualAxis = hasKg && hasPct;

  const leftX = 52;
  const rightX = width - (dualAxis ? 52 : 44);
  const topY = 36;
  const bottomY = 184;
  const plotH = bottomY - topY;
  const plotW = rightX - leftX;
  const xForDate = dateStr => {
    const offset = diffDaysYmd(minDate, dateStr);
    return Number((leftX + (offset / totalSpanDays) * plotW).toFixed(2));
  };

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

  const yKg = v => Number((bottomY - ((v - minKg) / spanKg) * plotH).toFixed(2));
  const yPct = v => Number((bottomY - ((v - minPct) / spanPct) * plotH).toFixed(2));

  let grid = `<text x="8" y="22" font-size="10.5" fill="currentColor" opacity="0.65">${hasKg ? "kg" : "%"}</text>`;
  if (dualAxis) {
    grid += `<text x="${width - 8}" y="22" text-anchor="end" font-size="10.5" fill="currentColor" opacity="0.65">%</text>`;
  }
  for (let k = 0; k <= 3; k++) {
    const y = bottomY - (plotH * k) / 3;
    grid += `<line x1="${leftX}" y1="${y}" x2="${rightX}" y2="${y}" stroke="currentColor" opacity="0.12" />`;
    if (hasKg) {
      const valKg = minKg + (spanKg * k) / 3;
      grid += `<text x="8" y="${y + 4}" font-size="11" fill="currentColor" opacity="0.65">${valKg.toFixed(1)}</text>`;
      if (dualAxis) {
        const valPct = minPct + (spanPct * k) / 3;
        grid += `<text x="${width - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="currentColor" opacity="0.65">${valPct.toFixed(1)}</text>`;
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
    if (key === "weight") {
      // Muted raw weight markers with tooltip showing both raw and EWMA trend weight
      const rawPts = series
        .filter(m => getChartMetricValue(m, "weight") > 0)
        .map(m => {
          const v = getChartMetricValue(m, "weight");
          const tr = trendByDate.get(m.date);
          return {
            x: xForDate(m.date),
            y: yKg(v),
            date: m.date,
            val: v,
            trendVal: tr ? tr.trendWeight : v
          };
        });
      if (rawPts.length) {
        const sIdx = plottedKeys.length;
        plottedKeys.push("weight");
        if (sIdx === 0) firstSeriesLen = rawPts.length;
        pointsSvg += rawPts.map((p, ptIdx) => {
          const label = `${p.date} · Poids brut : ${formatDec(p.val, 1)} kg · Tendance EWMA : ${formatDec(p.trendVal, 1)} kg`;
          return `<g class="chart-point chart-metric-point" role="graphics-symbol" tabindex="-1" data-chart-series="${sIdx}" data-chart-index="${ptIdx}" data-chart-date="${escapeHtml(p.date)}" data-metric="weight" aria-label="${escapeHtml(label)}"><title>${escapeHtml(label)}</title><circle cx="${p.x}" cy="${p.y}" r="13" fill="transparent" /><circle class="chart-focus-ring" cx="${p.x}" cy="${p.y}" r="9" fill="transparent" /><circle class="chart-dot" data-series="weight-raw" data-date="${escapeHtml(p.date)}" cx="${p.x}" cy="${p.y}" r="3.4" fill="${meta.color}" fill-opacity="0.35" stroke="${meta.color}" stroke-opacity="0.6" stroke-width="1" /></g>`;
        }).join("");
      }

      // Primary solid EWMA trend curve
      const trendPts = visibleTrendSeries
        .filter(p => p.date >= minDate && p.date <= maxDate)
        .map(p => ({ x: xForDate(p.date), y: yKg(p.trendWeight), date: p.date, raw: p.rawWeight, trend: p.trendWeight }));
      if (trendPts.length > 1) {
        polylinesSvg += `<polyline data-series="weight-trend" fill="none" stroke="${meta.color}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" points="${trendPts.map(p => `${p.x},${p.y}`).join(" ")}" />`;
      }
      return;
    }
    const allPts = [];
    series.forEach(m => {
      const v = getChartMetricValue(m, key);
      if (v > 0) {
        allPts.push({ x: xForDate(m.date), y: yFn(v), date: m.date, val: v });
      }
    });
    if (allPts.length > 1) {
      polylinesSvg += `<polyline data-series="${escapeHtml(key)}" fill="none" stroke="${meta.color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="${allPts.map(p => `${p.x},${p.y}`).join(" ")}" />`;
    }
    if (allPts.length) {
      const sIdx = plottedKeys.length;
      plottedKeys.push(key);
      if (sIdx === 0) firstSeriesLen = allPts.length;
      pointsSvg += allPts.map((p, ptIdx) => {
        const label = `${p.date} · ${meta.label} : ${formatDec(p.val, 1)} ${meta.unit}`;
        return `<g class="chart-point chart-metric-point" role="graphics-symbol" tabindex="-1" data-chart-series="${sIdx}" data-chart-index="${ptIdx}" data-chart-date="${escapeHtml(p.date)}" data-metric="${escapeHtml(key)}" aria-label="${escapeHtml(label)}"><title>${escapeHtml(label)}</title><circle cx="${p.x}" cy="${p.y}" r="13" fill="transparent" /><circle class="chart-focus-ring" cx="${p.x}" cy="${p.y}" r="9" fill="transparent" /><circle class="chart-dot" data-series="${escapeHtml(key)}" data-date="${escapeHtml(p.date)}" cx="${p.x}" cy="${p.y}" r="3.6" fill="${meta.color}" /></g>`;
      }).join("");
    }
  });

  const includeYear = totalSpanDays > 300;
  const dateTicks = buildCalendarDateTicks(minDate, maxDate, totalSpanDays, xForDate);
  const dateLabels = dateTicks.map((t, idx) => {
    const anchor = idx === 0 ? "start" : (idx === dateTicks.length - 1 ? "end" : "middle");
    return `<text x="${t.x}" y="210" text-anchor="${anchor}" font-size="10" fill="currentColor" opacity="0.65">${escapeHtml(formatAxisDate(t.date, includeYear))}</text>`;
  }).join("");

  svgEl.innerHTML = `<g aria-hidden="true" pointer-events="none">${grid}${polylinesSvg}${dateLabels}</g><g class="chart-points">${pointsSvg}</g>`;

  const metricSummaries = activeKeys.map(k => {
    const meta = CHART_METRICS[k];
    const vals = series.map(m => getChartMetricValue(m, k)).filter(v => v > 0);
    if (!vals.length) return `${meta.label} : aucune donnée`;
    const first = vals[0];
    const last = vals[vals.length - 1];
    if (vals.length >= 2) {
      const diff = Number((last - first).toFixed(1));
      const sign = diff > 0 ? "+" : "";
      return `${meta.label} : dernier ${formatDec(last, 1)} ${meta.unit} (${sign}${formatDec(diff, 1)} ${meta.unit})`;
    }
    return `${meta.label} : ${formatDec(last, 1)} ${meta.unit}`;
  });
  if (hasTarget) {
    metricSummaries.push(`objectif poids ${formatDec(profile.targetWeightKg, 1)} kg`);
  }
  const periodTxt = series.length === 1
    ? `1 pesée le ${series[0].date}`
    : `${series.length} pesées du ${series[0].date} au ${series[series.length - 1].date}`;
  const navHint = plottedKeys.length > 1
    ? "Utilisez les flèches gauche et droite pour parcourir les dates, haut et bas pour changer de courbe."
    : "Utilisez les flèches gauche et droite pour parcourir les points.";
  const ariaSummary = `Graphique d'évolution des mesures (${periodTxt}). ${metricSummaries.join(" ; ")}.`;
  svgEl.setAttribute("aria-label", `${ariaSummary} ${navHint}`);
  if (summaryEl) {
    summaryEl.textContent = `${ariaSummary} Consultez le tableau Historique des pesées ci-dessous pour le détail complet.`;
  }

  syncChartController(svgEl, {
    readoutEl,
    announcerEl,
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
  announcerEl = null,
  tableBodyEl = null,
  meals,
  profile,
  dayType,
  metaPhase,
  selectedDate,
  range
}) {
  const calc = computeTargets(profile, metaPhase);
  const selYmd = isValidCalendarDate(selectedDate) ? selectedDate : getTodayYmd();
  const activeTarget = getTargetForDate(calc, dayType, selYmd);
  const dayMeals = meals.filter(m => (m.date || getTodayYmd()) === selYmd);
  const planKcal = dayMeals.filter(m => m.source === "plan").reduce((s, m) => s + m.kcal, 0);
  const extraKcal = dayMeals.filter(m => m.source !== "plan").reduce((s, m) => s + m.kcal, 0);
  const totalKcal = planKcal + extraKcal;
  const totalP = dayMeals.reduce((s, m) => s + (m.p || 0), 0);
  const totalL = dayMeals.reduce((s, m) => s + (m.l || 0), 0);
  const totalG = dayMeals.reduce((s, m) => s + (m.g || 0), 0);

  const dayTargetKcal = activeTarget ? activeTarget.kcal : 0;
  const targetKcal = calc ? calc.avg.kcal : 0; // the period is compared to the weekly average
  const denom = dayTargetKcal > 0 ? Math.max(dayTargetKcal, totalKcal) : Math.max(1, totalKcal);
  const planPct = totalKcal > 0 ? (planKcal / denom) * 100 : 0;
  const extraPct = totalKcal > 0 ? (extraKcal / denom) * 100 : 0;

  let gapHtml = "";
  if (activeTarget) {
    const diff = Math.round(totalKcal - dayTargetKcal);
    const gapTxt = diff === 0
      ? "sur la cible"
      : (diff > 0 ? `+${formatInt(diff)} kcal au-dessus` : `-${formatInt(Math.abs(diff))} kcal restants`);
    gapHtml = ` · Cible <strong>${formatInt(dayTargetKcal)} kcal</strong> (${escapeHtml(gapTxt)})`;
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
    legendItems.push(`<span class="legend-item"><span class="nums" style="color:var(--danger);font-weight:600;">-- Cible moy. ${formatInt(targetKcal)} kcal</span></span>`);
  }
  legendEl.innerHTML = legendItems.join("");

  if (!allSortedDates.length) {
    renderEmptySvg(svgEl, ["Enregistrez un repas pour afficher", "le rapport graphique des apports."], {
      readoutEl,
      title: "Rapport graphique des apports caloriques"
    });
    if (tableBodyEl) {
      tableBodyEl.innerHTML = `<tr role="row"><td role="cell" colspan="5" class="muted" style="text-align:center;padding:12px;">Aucun repas enregistré.</td></tr>`;
    }
    return;
  }
  if (!loggedDays.length) {
    renderEmptySvg(svgEl, ["Aucun repas enregistré sur cette période.", "Changez le filtre de temps ou la date."], {
      readoutEl,
      title: "Rapport graphique des apports caloriques"
    });
    if (tableBodyEl) {
      tableBodyEl.innerHTML = `<tr role="row"><td role="cell" colspan="5" class="muted" style="text-align:center;padding:12px;">Aucun repas enregistré sur cette période.</td></tr>`;
    }
    return;
  }
  svgEl.classList.remove("is-empty");

  // Precompute 7-day rolling averages over logged dates in O(N) using a sliding window
  const rollingByDate = new Map();
  if (allSortedDates.length) {
    const epochDays = allSortedDates.map(ymdToEpochDay);
    const dayTotals = allSortedDates.map(dt => {
      const e = byDate.get(dt);
      return e.plan + e.extra;
    });
    let winLeft = 0;
    let winSum = 0;
    for (let i = 0; i < allSortedDates.length; i++) {
      winSum += dayTotals[i];
      const minDay = epochDays[i] - 6;
      while (epochDays[winLeft] < minDay) {
        winSum -= dayTotals[winLeft];
        winLeft++;
      }
      const count = i - winLeft + 1;
      rollingByDate.set(allSortedDates[i], { avg: winSum / count, count });
    }
  }

  let displayDays = days;
  if (range === "all" && days.length > MAX_CALORIE_CHART_BARS) {
    const bucketCount = MAX_CALORIE_CHART_BARS;
    displayDays = [];
    for (let b = 0; b < bucketCount; b++) {
      const startIdx = Math.floor((b * days.length) / bucketCount);
      const endIdx = Math.floor(((b + 1) * days.length) / bucketCount);
      if (endIdx <= startIdx) continue;
      let bPlan = 0;
      let bExtra = 0;
      let bLogged = 0;
      let lastLoggedDate = null;
      let containsSel = false;
      for (let j = startIdx; j < endIdx; j++) {
        const item = days[j];
        if (item.date === selYmd) containsSel = true;
        if (item.hasLogs) {
          bPlan += item.plan;
          bExtra += item.extra;
          bLogged++;
          lastLoggedDate = item.date;
        }
      }
      const firstDate = days[startIdx].date;
      const lastDate = days[endIdx - 1].date;
      displayDays.push({
        date: lastDate,
        rangeStart: firstDate,
        rangeEnd: lastDate,
        bucketDays: bLogged,
        plan: bLogged ? bPlan / bLogged : 0,
        extra: bLogged ? bExtra / bLogged : 0,
        hasLogs: bLogged > 0,
        isSel: containsSel,
        rollingDate: lastLoggedDate
      });
    }
  }

  let maxDay = 0;
  for (let i = 0; i < displayDays.length; i++) {
    const tot = displayDays[i].plan + displayDays[i].extra;
    if (tot > maxDay) maxDay = tot;
  }
  const rawMax = Math.max(maxDay, targetKcal, 500);
  const yMax = Math.ceil((rawMax * 1.15) / 250) * 250;

  const width = getChartWidth(svgEl, displayDays.length);
  svgEl.setAttribute("viewBox", `0 0 ${width} 230`);
  const leftX = 48;
  const rightX = width - 12;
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

  const slotW = plotW / displayDays.length;
  const barW = Math.min(44, Math.max(2, slotW * 0.65));
  const labelStep = displayDays.length > 14 ? Math.max(2, Math.ceil((displayDays.length - 1) / 5)) : 2;
  const selIdx = displayDays.findIndex(d => (d.isSel !== undefined ? d.isSel : d.date === selYmd));
  const rollingPts = [];
  let staticLabels = "";
  const rollByDate = new Map();

  const bars = displayDays.map((d, i) => {
    const cx = Number((leftX + slotW * i + slotW / 2).toFixed(1));
    const x = Number((cx - barW / 2).toFixed(1));
    const bw = Number(barW.toFixed(1));
    const total = d.plan + d.extra;
    const planH = Number(((d.plan / yMax) * plotH).toFixed(1));
    const extraH = Number(((d.extra / yMax) * plotH).toFixed(1));
    const yPlan = Number((bottomY - planH).toFixed(1));
    const yExtra = Number((yPlan - extraH).toFixed(1));
    const isSel = d.isSel !== undefined ? d.isSel : (d.date === selYmd);
    const dm = `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`;

    let rollTxt = "";
    if (d.hasLogs) {
      const rollDate = d.rollingDate || d.date;
      const roll = rollingByDate.get(rollDate);
      if (roll) {
        const rollRounded = Math.round(roll.avg);
        rollByDate.set(d.date, rollRounded);
        rollingPts.push({ cx, y: Number(yFor(roll.avg).toFixed(1)), date: rollDate, val: rollRounded, count: roll.count });
        if (roll.count >= 2) {
          rollTxt = ` · Moy. 7 j : ${formatInt(rollRounded)} kcal`;
        }
      }
    }

    const tip = d.hasLogs
      ? (d.rangeStart && d.rangeStart !== d.rangeEnd
          ? `${d.rangeStart} → ${d.rangeEnd} (${d.bucketDays} j) · Moy. ${formatInt(total)} kcal/j (Plan ${formatInt(d.plan)} / Hors repas ${formatInt(d.extra)})${rollTxt}`
          : `${d.date} · Apports caloriques : ${formatInt(total)} kcal (Plan ${formatInt(d.plan)} / Hors repas ${formatInt(d.extra)})${rollTxt}`)
      : `${d.date} · Apports caloriques : aucun repas enregistré`;
    const rx = Number(Math.min(4, barW / 3).toFixed(1));
    const selBg = isSel ? `<rect x="${Number((x - 3).toFixed(1))}" y="${topY - 6}" width="${Number((barW + 6).toFixed(1))}" height="${plotH + 10}" rx="5" fill="currentColor" opacity="0.07" />` : "";
    const fx = Number((x - 3).toFixed(1));
    const fy = topY - 4;
    const fw = Number((barW + 6).toFixed(1));
    const fh = plotH + 8;
    const focusBox = `<path class="chart-focus-box" d="M${fx} ${fy}h${fw}v${fh}h-${fw}Z" fill="transparent" />`;
    const rectPlan = d.plan > 0 ? `<rect x="${x}" y="${yPlan}" width="${bw}" height="${Math.max(1, planH)}" fill="var(--accent)" rx="${d.extra > 0 ? 0 : rx}" />` : "";
    const rectExtra = d.extra > 0 ? `<rect x="${x}" y="${yExtra}" width="${bw}" height="${Math.max(1, extraH)}" fill="var(--fat)" rx="${rx}" />` : "";
    const emptyTick = !d.hasLogs ? `<circle cx="${cx}" cy="${bottomY - 2}" r="1.8" fill="currentColor" opacity="0.22" />` : "";

    const showKcalLbl = d.hasLogs && (displayDays.length <= 7 || isSel);
    const topLabelY = Math.max(26, yExtra - 5);
    const totalLbl = showKcalLbl
      ? `<text x="${cx}" y="${topLabelY}" text-anchor="middle" font-size="11" fill="currentColor" stroke="var(--surface-2)" stroke-width="3" paint-order="stroke">${formatInt(total)}</text>`
      : "";

    let showDateLbl = false;
    if (displayDays.length <= 7) {
      showDateLbl = true;
    } else if (isSel) {
      showDateLbl = true;
    } else {
      const nearSel = selIdx >= 0 && Math.abs(i - selIdx) === 1;
      const beforeLast = i === displayDays.length - 2;
      if (!nearSel && !beforeLast) {
        if (displayDays.length <= 14) showDateLbl = (i % 2 === 0 || i === displayDays.length - 1);
        else showDateLbl = (i === 0 || i === displayDays.length - 1 || i % labelStep === 0);
      }
    }

    const dateLbl = showDateLbl
      ? `<text x="${cx}" y="208" text-anchor="middle" font-size="11" font-weight="${isSel ? "700" : "400"}" fill="currentColor" opacity="${isSel ? "1" : "0.68"}">${escapeHtml(dm)}</text>`
      : "";
    staticLabels += `${totalLbl}${dateLbl}`;

    return `<g class="chart-point chart-day-point" role="graphics-symbol" tabindex="-1" data-chart-index="${i}" data-chart-date="${escapeHtml(d.date)}" aria-label="${escapeHtml(tip)}"><title>${escapeHtml(tip)}</title>${selBg}${focusBox}${rectPlan}${rectExtra}${emptyTick}</g>`;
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
                  <text x="${rightX}" y="18" text-anchor="end" font-size="10.5" font-weight="600" fill="var(--danger)">Cible moy. ${formatInt(targetKcal)} kcal</text>`;
  }

  svgEl.innerHTML = `<g aria-hidden="true" pointer-events="none">${grid}</g><g class="chart-points">${bars}</g><g aria-hidden="true" pointer-events="none">${targetLine}${trendSvg}${staticLabels}</g>`;

  if (tableBodyEl) {
    tableBodyEl.innerHTML = days.map(d => {
      const total = d.plan + d.extra;
      const rollEntry = rollingByDate.get(d.date);
      const rollVal = rollEntry ? Math.round(rollEntry.avg) : rollByDate.get(d.date);
      const dateCell = d.date === selYmd ? `<strong>${escapeHtml(d.date)}</strong>` : escapeHtml(d.date);
      return `<tr role="row">
        <td role="cell" data-label="Date" class="nums">${dateCell}</td>
        <td role="cell" data-label="Plan (kcal)" class="nums">${d.hasLogs ? formatInt(d.plan) : "—"}</td>
        <td role="cell" data-label="Hors repas (kcal)" class="nums">${d.hasLogs ? formatInt(d.extra) : "—"}</td>
        <td role="cell" data-label="Total (kcal)" class="nums">${d.hasLogs ? `<strong>${formatInt(total)}</strong>` : "—"}</td>
        <td role="cell" data-label="Moy. mobile 7 j" class="nums">${rollVal !== undefined ? `${formatInt(rollVal)} kcal` : "—"}</td>
      </tr>`;
    }).join("");
  }

  const periodLabel = range === "all"
    ? `historique complet (${days.length} j)`
    : `${days.length} jours`;
  const dateRangeTxt = days.length === 1
    ? `le ${days[0].date}`
    : `du ${days[0].date} au ${days[days.length - 1].date}`;
  const summaryParts = [
    `Rapport graphique des apports caloriques sur ${periodLabel} (${loggedDays.length} j suivis, ${dateRangeTxt})`,
    `moyenne ${formatInt(avgKcal)} kcal/j`
  ];
  if (targetKcal > 0) summaryParts.push(`cible ${formatInt(targetKcal)} kcal`);
  if (rollingPts.length) {
    summaryParts.push(`moyenne mobile 7 j : ${formatInt(rollingPts[rollingPts.length - 1].val)} kcal`);
  }
  summaryParts.push(`date sélectionnée ${selYmd} : ${formatInt(totalKcal)} kcal`);
  svgEl.setAttribute("aria-label", `${summaryParts.join(", ")}. Utilisez les flèches gauche et droite pour parcourir les jours.`);

  syncChartController(svgEl, {
    readoutEl,
    announcerEl,
    defaultSeriesIdx: 0,
    defaultPointIdx: selIdx >= 0 ? selIdx : Math.max(0, displayDays.length - 1)
  });
}
