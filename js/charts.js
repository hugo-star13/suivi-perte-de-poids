import {
  computeTargets,
  computeWeightTrendSeries,
  getChartMetricValue,
  getProfileLeanKg,
  getProfileMusclePct,
} from "./calculator.js";
import {
  addDaysYmd,
  diffDaysYmd,
  escapeHtml,
  formatDec,
  formatInt,
  getTodayYmd,
  isValidCalendarDate,
} from "./utils.js";

export const CHART_METRICS = {
  weight: { label: "Poids", unit: "kg", axis: "kg", color: "var(--accent)" },
  fat: { label: "MG", unit: "%", axis: "pct", color: "var(--fat)" },
  muscle: { label: "Muscle", unit: "%", axis: "pct", color: "var(--protein)" },
  lean: { label: "Masse maigre", unit: "kg", axis: "kg", color: "var(--carb)" },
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
  "30d": 30,
};

function renderChartLegend(
  legendEl,
  activeKeys,
  visibleSeries,
  visibleTrendSeries,
  selectedMetrics,
  profileLeanKg,
  profileMusclePct,
) {
  const items = [];
  activeKeys.forEach((k) => {
    const meta = CHART_METRICS[k];
    if (k === "weight") {
      const latestTrend = visibleTrendSeries.length
        ? `${formatDec(visibleTrendSeries[visibleTrendSeries.length - 1].trendWeight, 1)} kg`
        : "—";
      const rawVals = visibleSeries.map((m) => getChartMetricValue(m, "weight")).filter((v) => v > 0);
      const latestRaw = rawVals.length ? `${formatDec(rawVals[rawVals.length - 1], 1)} kg` : "—";
      items.push(
        `<span class="legend-item"><span class="legend-swatch" style="background:${meta.color}"></span><span><strong>Tendance EWMA</strong> : <span class="nums">${escapeHtml(latestTrend)}</span></span></span>`,
      );
      items.push(
        `<span class="legend-item"><span class="legend-swatch legend-swatch-muted" style="background:${meta.color}"></span><span>Poids brut : <span class="nums">${escapeHtml(latestRaw)}</span></span></span>`,
      );
      return;
    }
    const vals = visibleSeries.map((m) => getChartMetricValue(m, k)).filter((v) => v > 0);
    const latest = vals.length ? `${formatDec(vals[vals.length - 1], 1)} ${meta.unit}` : "—";
    items.push(
      `<span class="legend-item"><span class="legend-swatch" style="background:${meta.color}"></span><span><strong>${escapeHtml(meta.label)}</strong> : <span class="nums">${escapeHtml(latest)}</span></span></span>`,
    );
  });
  if (selectedMetrics.has("lean") && profileLeanKg !== null) {
    items.push(
      `<span class="legend-item"><span class="nums">Réf. LBM : ${escapeHtml(formatDec(profileLeanKg, 1))} kg</span></span>`,
    );
  }
  if (selectedMetrics.has("muscle") && profileMusclePct !== null) {
    items.push(
      `<span class="legend-item"><span class="nums">Réf. Muscle : ${escapeHtml(formatDec(profileMusclePct, 1))} %</span></span>`,
    );
  }
  legendEl.innerHTML = items.join("");
}

function renderEmptySvg(svgEl, lines, labelPrefix = "") {
  svgEl.classList.add("is-empty");
  svgEl.setAttribute("viewBox", "0 0 360 110");
  const msg = lines.join(" ").replace(/\s+/g, " ").trim();
  svgEl.setAttribute("aria-label", labelPrefix ? `${labelPrefix} : ${msg}` : msg);
  const startY = lines.length === 1 ? 58 : 48;
  const tspans = lines
    .map((line, idx) => `<tspan x="180" y="${startY + idx * 18}">${escapeHtml(line)}</tspan>`)
    .join("");
  svgEl.innerHTML = `<text text-anchor="middle" font-size="13" fill="currentColor" opacity="0.68">${tspans}</text>`;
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

export function renderWeightChart({
  svgEl,
  legendEl,
  summaryEl,
  measures,
  measuresSorted = false,
  profile,
  selectedMetrics,
  range = "all",
}) {
  const activeKeys = CHART_METRIC_ORDER.filter((k) => selectedMetrics.has(k));
  const filtered = measures.filter((m) => m && isValidCalendarDate(m.date));
  const allSeries = measuresSorted ? filtered : filtered.sort((a, b) => a.date.localeCompare(b.date));

  // Compute EWMA trend over full chronological history BEFORE slicing to the active range
  const fullTrendSeries = computeWeightTrendSeries(allSeries);
  const trendByDate = new Map(fullTrendSeries.map((p) => [p.date, p]));

  const winDays = WEIGHT_RANGE_DAYS[range] || null;
  let windowStart = null;
  if (winDays && allSeries.length) {
    const anchorDate = allSeries[allSeries.length - 1].date;
    windowStart = addDaysYmd(anchorDate, -(winDays - 1));
  }

  const windowedSeries = windowStart ? allSeries.filter((m) => m.date >= windowStart) : allSeries;
  const visibleTrendSeries = windowStart ? fullTrendSeries.filter((p) => p.date >= windowStart) : fullTrendSeries;
  const series = windowedSeries.filter((m) => activeKeys.some((k) => getChartMetricValue(m, k) > 0));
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
        ? windowStart
          ? ["Aucune mesure sur cette période.", "Élargissez le filtre ou ajoutez une pesée."]
          : ["Aucune donnée renseignée pour", "les courbes sélectionnées."]
        : ["Ajoutez une mesure pour afficher", "la courbe d'évolution."];
    }
    renderEmptySvg(svgEl, lines, "Graphique d'évolution des mesures");
    if (summaryEl) {
      summaryEl.textContent = lines.join(" ").replace(/\s+/g, " ").trim();
    }
    return;
  }

  const minDate = series[0].date;
  const maxDate = series[series.length - 1].date;
  const totalSpanDays = diffDaysYmd(minDate, maxDate);
  if (totalSpanDays <= 0) {
    const lines = windowStart
      ? ["1 seule date mesurée sur cette période.", "Élargissez le filtre ou ajoutez une pesée."]
      : ["1 seule date mesurée pour le moment.", "Ajoutez une 2e pesée pour tracer la courbe."];
    renderEmptySvg(svgEl, lines, "Graphique d'évolution des mesures");
    if (summaryEl) {
      summaryEl.textContent = lines.join(" ").replace(/\s+/g, " ").trim();
    }
    return;
  }

  svgEl.classList.remove("is-empty");
  svgEl.setAttribute("viewBox", "0 0 640 230");

  const kgKeys = activeKeys.filter((k) => CHART_METRICS[k].axis === "kg");
  const pctKeys = activeKeys.filter((k) => CHART_METRICS[k].axis === "pct");
  const kgVals = kgKeys.flatMap((k) => series.map((m) => getChartMetricValue(m, k)).filter((v) => v > 0));
  if (selectedMetrics.has("weight") && visibleTrendSeries.length) {
    visibleTrendSeries.forEach((p) => {
      if (p.date >= minDate && p.date <= maxDate && p.trendWeight > 0) {
        kgVals.push(p.trendWeight);
      }
    });
  }
  const pctVals = pctKeys.flatMap((k) => series.map((m) => getChartMetricValue(m, k)).filter((v) => v > 0));

  const hasKg = kgVals.length > 0;
  const hasPct = pctVals.length > 0;
  const dualAxis = hasKg && hasPct;

  const leftX = 52;
  const rightX = dualAxis ? 588 : 596;
  const topY = 36;
  const bottomY = 184;
  const plotH = bottomY - topY;
  const plotW = rightX - leftX;
  const xForDate = (dateStr) => {
    const offset = diffDaysYmd(minDate, dateStr);
    return Number((leftX + (offset / totalSpanDays) * plotW).toFixed(2));
  };

  let minKg = 0;
  let maxKg = 2;
  let spanKg = 2;
  const hasTarget =
    selectedMetrics.has("weight") && hasKg && typeof profile.targetWeightKg === "number" && profile.targetWeightKg > 0;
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

  const yKg = (v) => Number((bottomY - ((v - minKg) / spanKg) * plotH).toFixed(2));
  const yPct = (v) => Number((bottomY - ((v - minPct) / spanPct) * plotH).toFixed(2));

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

  let curvesSvg = "";
  activeKeys.forEach((key) => {
    const meta = CHART_METRICS[key];
    const yFn = meta.axis === "kg" ? yKg : yPct;
    if (key === "weight") {
      // Muted raw weight markers with tooltip showing both raw and EWMA trend weight
      const rawPts = series
        .filter((m) => getChartMetricValue(m, "weight") > 0)
        .map((m) => {
          const v = getChartMetricValue(m, "weight");
          const tr = trendByDate.get(m.date);
          return {
            x: xForDate(m.date),
            y: yKg(v),
            date: m.date,
            val: v,
            trendVal: tr ? tr.trendWeight : v,
          };
        });
      curvesSvg += rawPts
        .map(
          (p) =>
            `<circle data-series="weight-raw" data-date="${escapeHtml(p.date)}" cx="${p.x}" cy="${p.y}" r="3.4" fill="${meta.color}" fill-opacity="0.35" stroke="${meta.color}" stroke-opacity="0.6" stroke-width="1"><title>${escapeHtml(p.date)} · Poids brut : ${formatDec(p.val, 1)} kg · Tendance EWMA : ${formatDec(p.trendVal, 1)} kg</title></circle>`,
        )
        .join("");

      // Primary solid EWMA trend curve
      const trendPts = visibleTrendSeries
        .filter((p) => p.date >= minDate && p.date <= maxDate)
        .map((p) => ({
          x: xForDate(p.date),
          y: yKg(p.trendWeight),
          date: p.date,
          raw: p.rawWeight,
          trend: p.trendWeight,
        }));
      if (trendPts.length > 1) {
        curvesSvg += `<polyline data-series="weight-trend" fill="none" stroke="${meta.color}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" points="${trendPts.map((p) => `${p.x},${p.y}`).join(" ")}" />`;
      }
      return;
    }
    const allPts = [];
    series.forEach((m) => {
      const v = getChartMetricValue(m, key);
      if (v > 0) {
        allPts.push({ x: xForDate(m.date), y: yFn(v), date: m.date, val: v });
      }
    });
    if (allPts.length > 1) {
      curvesSvg += `<polyline data-series="${escapeHtml(key)}" fill="none" stroke="${meta.color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="${allPts.map((p) => `${p.x},${p.y}`).join(" ")}" />`;
    }
    curvesSvg += allPts
      .map(
        (p) =>
          `<circle data-series="${escapeHtml(key)}" data-date="${escapeHtml(p.date)}" cx="${p.x}" cy="${p.y}" r="3.6" fill="${meta.color}"><title>${escapeHtml(p.date)} · ${escapeHtml(meta.label)} : ${formatDec(p.val, 1)} ${escapeHtml(meta.unit)}</title></circle>`,
      )
      .join("");
  });

  const includeYear = totalSpanDays > 300;
  const dateTicks = buildCalendarDateTicks(minDate, maxDate, totalSpanDays, xForDate);
  const dateLabels = dateTicks
    .map((t, idx) => {
      const anchor = idx === 0 ? "start" : idx === dateTicks.length - 1 ? "end" : "middle";
      return `<text x="${t.x}" y="210" text-anchor="${anchor}" font-size="10" fill="currentColor" opacity="0.65">${escapeHtml(formatAxisDate(t.date, includeYear))}</text>`;
    })
    .join("");

  svgEl.innerHTML = `${grid}${curvesSvg}${dateLabels}`;

  const metricSummaries = activeKeys.map((k) => {
    const meta = CHART_METRICS[k];
    const vals = series.map((m) => getChartMetricValue(m, k)).filter((v) => v > 0);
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
  const periodTxt =
    series.length === 1
      ? `1 pesée le ${series[0].date}`
      : `${series.length} pesées du ${series[0].date} au ${series[series.length - 1].date}`;
  const ariaSummary = `Graphique d'évolution des mesures (${periodTxt}). ${metricSummaries.join(" ; ")}.`;
  svgEl.setAttribute("aria-label", ariaSummary);
  if (summaryEl) {
    summaryEl.textContent = `${ariaSummary} Consultez le tableau Historique des pesées ci-dessous pour le détail complet.`;
  }
}

export function renderCalorieReport({
  splitWrapEl,
  statsEl,
  legendEl,
  svgEl,
  tableBodyEl,
  meals,
  profile,
  dayType,
  metaPhase,
  selectedDate,
  range,
}) {
  const calc = computeTargets(profile, metaPhase);
  const activeTarget = calc ? calc[dayType] || calc.avg : null;
  const selYmd = isValidCalendarDate(selectedDate) ? selectedDate : getTodayYmd();
  const dayMeals = meals.filter((m) => (m.date || getTodayYmd()) === selYmd);
  const planKcal = dayMeals.filter((m) => m.source === "plan").reduce((s, m) => s + m.kcal, 0);
  const extraKcal = dayMeals.filter((m) => m.source !== "plan").reduce((s, m) => s + m.kcal, 0);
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
    const gapTxt =
      diff === 0
        ? "sur la cible"
        : diff > 0
          ? `+${formatInt(diff)} kcal au-dessus`
          : `-${formatInt(Math.abs(diff))} kcal restants`;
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

  splitWrapEl.innerHTML = `<div class="muted nums">Date <strong>${escapeHtml(selYmd)}</strong> : <strong>${formatInt(totalKcal)} kcal</strong> (Plan : <span style="color:var(--accent);font-weight:600;">${formatInt(planKcal)}</span> · Hors repas : <span style="color:var(--fat);font-weight:600;">${formatInt(extraKcal)}</span>)${gapHtml}</div>
    <div class="stacked-bar" aria-label="Répartition Plan versus Hors repas">
      <span style="width:${planPct.toFixed(1)}%;background:var(--accent);" title="Plan : ${formatInt(planKcal)} kcal"></span>
      <span style="width:${extraPct.toFixed(1)}%;background:var(--fat);" title="Hors repas : ${formatInt(extraKcal)} kcal"></span>
    </div>
    ${macroGridHtml}`;

  const byDate = new Map();
  meals.forEach((m) => {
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
        days = allSortedDates.map((dt) => byDate.get(dt));
      }
    }
  } else {
    const winLen = range === "7d" ? 7 : range === "14d" ? 14 : 30;
    for (let k = winLen - 1; k >= 0; k--) {
      const dt = addDaysYmd(selYmd, -k);
      days.push(byDate.get(dt) || { date: dt, plan: 0, extra: 0, p: 0, hasLogs: false });
    }
  }

  const loggedDays = days.filter((d) => d.hasLogs);
  const sumPlan = loggedDays.reduce((s, d) => s + d.plan, 0);
  const sumExtra = loggedDays.reduce((s, d) => s + d.extra, 0);
  const sumKcal = sumPlan + sumExtra;
  const sumP = loggedDays.reduce((s, d) => s + d.p, 0);
  const avgKcal = loggedDays.length ? Math.round(sumKcal / loggedDays.length) : 0;
  const avgP = loggedDays.length ? Math.round(sumP / loggedDays.length) : 0;
  const planShare = sumKcal > 0 ? Math.round((sumPlan / sumKcal) * 100) : null;
  const avgGapSub =
    loggedDays.length && targetKcal > 0
      ? (() => {
          const diff = avgKcal - Math.round(targetKcal);
          return diff === 0
            ? "sur la cible"
            : diff > 0
              ? `+${formatInt(diff)} vs cible`
              : `-${formatInt(Math.abs(diff))} vs cible`;
        })()
      : loggedDays.length
        ? "moy. sur jours loggés"
        : "aucune donnée";

  if (statsEl) {
    statsEl.innerHTML = `
      <div class="stat-box">
        <div class="muted">Moyenne / j loggé</div>
        <div class="kpi-sm nums">${loggedDays.length ? `${formatInt(avgKcal)} kcal` : "—"}</div>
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
    `<span class="legend-item"><span class="legend-swatch" style="background:var(--fat)"></span><span>Hors repas / écarts</span></span>`,
  ];
  if (loggedDays.length >= 2) {
    legendItems.push(
      `<span class="legend-item"><span class="legend-swatch" style="background:var(--carb)"></span><span>Moy. mobile 7 j</span></span>`,
    );
  }
  if (targetKcal > 0) {
    legendItems.push(
      `<span class="legend-item"><span class="nums" style="color:var(--danger);font-weight:600;">-- Cible ${formatInt(targetKcal)} kcal</span></span>`,
    );
  }
  legendEl.innerHTML = legendItems.join("");

  if (!allSortedDates.length) {
    renderEmptySvg(
      svgEl,
      ["Enregistrez un repas pour afficher", "le rapport graphique des apports."],
      "Rapport graphique des apports caloriques",
    );
    if (tableBodyEl) {
      tableBodyEl.innerHTML = `<tr><td colspan="5" class="muted" style="text-align:center;padding:12px;">Aucun repas enregistré.</td></tr>`;
    }
    return;
  }
  if (!loggedDays.length) {
    renderEmptySvg(
      svgEl,
      ["Aucun repas enregistré sur cette période.", "Changez le filtre de temps ou la date."],
      "Rapport graphique des apports caloriques",
    );
    if (tableBodyEl) {
      tableBodyEl.innerHTML = `<tr><td colspan="5" class="muted" style="text-align:center;padding:12px;">Aucun repas enregistré sur cette période.</td></tr>`;
    }
    return;
  }
  svgEl.classList.remove("is-empty");
  svgEl.setAttribute("viewBox", "0 0 640 230");

  // Precompute 7-day rolling averages over logged dates in O(N) using a sliding window
  const rollingByDate = new Map();
  if (allSortedDates.length) {
    const epochDays = allSortedDates.map(ymdToEpochDay);
    const dayTotals = allSortedDates.map((dt) => {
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
        rollingDate: lastLoggedDate,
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

  const leftX = 56;
  const rightX = 618;
  const topY = 34;
  const bottomY = 186;
  const plotW = rightX - leftX;
  const plotH = bottomY - topY;
  const yFor = (val) => bottomY - (Math.max(0, val) / yMax) * plotH;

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
  const selIdx = displayDays.findIndex((d) => (d.isSel !== undefined ? d.isSel : d.date === selYmd));
  const rollingPts = [];
  const rollByDate = new Map();

  const bars = displayDays
    .map((d, i) => {
      const cx = leftX + slotW * i + slotW / 2;
      const x = cx - barW / 2;
      const total = d.plan + d.extra;
      const planH = (d.plan / yMax) * plotH;
      const extraH = (d.extra / yMax) * plotH;
      const yPlan = bottomY - planH;
      const yExtra = yPlan - extraH;
      const isSel = d.isSel !== undefined ? d.isSel : d.date === selYmd;
      const dm = `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`;
      const tip = d.hasLogs
        ? d.rangeStart && d.rangeStart !== d.rangeEnd
          ? `${d.rangeStart} → ${d.rangeEnd} (${d.bucketDays} j) · Moy. ${formatInt(total)} kcal/j (Plan ${formatInt(d.plan)} / Hors repas ${formatInt(d.extra)})`
          : `${d.date} · Total ${formatInt(total)} kcal (Plan ${formatInt(d.plan)} / Hors repas ${formatInt(d.extra)})`
        : `${d.date} · Aucun repas enregistré`;
      const selBg = isSel
        ? `<rect x="${x - 3}" y="${topY - 6}" width="${barW + 6}" height="${plotH + 10}" rx="5" fill="currentColor" opacity="0.07" />`
        : "";
      const rectPlan =
        d.plan > 0
          ? `<rect x="${x}" y="${yPlan}" width="${barW}" height="${Math.max(1, planH)}" fill="var(--accent)" rx="${d.extra > 0 ? 0 : Math.min(4, barW / 3)}"><title>${escapeHtml(tip)}</title></rect>`
          : "";
      const rectExtra =
        d.extra > 0
          ? `<rect x="${x}" y="${yExtra}" width="${barW}" height="${Math.max(1, extraH)}" fill="var(--fat)" rx="${Math.min(4, barW / 3)}"><title>${escapeHtml(tip)}</title></rect>`
          : "";
      const emptyTick = !d.hasLogs
        ? `<circle cx="${cx}" cy="${bottomY - 2}" r="1.8" fill="currentColor" opacity="0.22"><title>${escapeHtml(tip)}</title></circle>`
        : "";

      if (d.hasLogs) {
        const rollDate = d.rollingDate || d.date;
        const roll = rollingByDate.get(rollDate);
        if (roll) {
          const rollRounded = Math.round(roll.avg);
          rollByDate.set(d.date, rollRounded);
          rollingPts.push({ cx, y: yFor(roll.avg), date: rollDate, val: rollRounded, count: roll.count });
        }
      }

      const showKcalLbl = d.hasLogs && (displayDays.length <= 7 || isSel);
      const topLabelY = Math.max(26, yExtra - 5);
      const totalLbl = showKcalLbl
        ? `<text x="${cx}" y="${topLabelY}" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.85">${formatInt(total)}</text>`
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
          if (displayDays.length <= 14) showDateLbl = i % 2 === 0 || i === displayDays.length - 1;
          else showDateLbl = i === 0 || i === displayDays.length - 1 || i % labelStep === 0;
        }
      }

      const dateLbl = showDateLbl
        ? `<text x="${cx}" y="208" text-anchor="middle" font-size="9.5" font-weight="${isSel ? "700" : "400"}" fill="currentColor" opacity="${isSel ? "1" : "0.68"}">${escapeHtml(dm)}</text>`
        : "";
      return `${selBg}${rectPlan}${rectExtra}${emptyTick}${totalLbl}${dateLbl}`;
    })
    .join("");

  let trendSvg = "";
  if (rollingPts.length >= 2) {
    trendSvg =
      `<polyline fill="none" stroke="var(--carb)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${rollingPts.map((pt) => `${pt.cx},${pt.y}`).join(" ")}" />` +
      rollingPts
        .map(
          (pt) =>
            `<circle cx="${pt.cx}" cy="${pt.y}" r="3.2" fill="var(--carb)"><title>${escapeHtml(pt.date)} · Moy. mobile 7 j : ${formatInt(pt.val)} kcal (${pt.count} j)</title></circle>`,
        )
        .join("");
  }

  let targetLine = "";
  if (targetKcal > 0) {
    const yt = yFor(targetKcal);
    targetLine = `<line x1="${leftX}" y1="${yt}" x2="${rightX}" y2="${yt}" stroke="var(--danger)" stroke-dasharray="5,5" stroke-width="1.6" />
                  <text x="${rightX}" y="18" text-anchor="end" font-size="10.5" font-weight="600" fill="var(--danger)">Cible ${formatInt(targetKcal)} kcal</text>`;
  }

  svgEl.innerHTML = `${grid}${bars}${targetLine}${trendSvg}`;

  if (tableBodyEl) {
    tableBodyEl.innerHTML = days
      .map((d) => {
        const total = d.plan + d.extra;
        const rollEntry = rollingByDate.get(d.date);
        const rollVal = rollEntry ? Math.round(rollEntry.avg) : rollByDate.get(d.date);
        const dateCell = d.date === selYmd ? `<strong>${escapeHtml(d.date)}</strong>` : escapeHtml(d.date);
        return `<tr>
        <td class="nums">${dateCell}</td>
        <td class="nums">${d.hasLogs ? formatInt(d.plan) : "—"}</td>
        <td class="nums">${d.hasLogs ? formatInt(d.extra) : "—"}</td>
        <td class="nums">${d.hasLogs ? `<strong>${formatInt(total)}</strong>` : "—"}</td>
        <td class="nums">${rollVal !== undefined ? `${formatInt(rollVal)} kcal` : "—"}</td>
      </tr>`;
      })
      .join("");
  }

  const periodLabel = range === "all" ? `historique complet (${days.length} j)` : `${days.length} jours`;
  const dateRangeTxt = days.length === 1 ? `le ${days[0].date}` : `du ${days[0].date} au ${days[days.length - 1].date}`;
  const summaryParts = [
    `Rapport graphique des apports caloriques sur ${periodLabel} (${loggedDays.length} j suivis, ${dateRangeTxt})`,
    `moyenne ${formatInt(avgKcal)} kcal/j`,
  ];
  if (targetKcal > 0) summaryParts.push(`cible ${formatInt(targetKcal)} kcal`);
  if (rollingPts.length) {
    summaryParts.push(`moyenne mobile 7 j : ${formatInt(rollingPts[rollingPts.length - 1].val)} kcal`);
  }
  summaryParts.push(`date sélectionnée ${selYmd} : ${formatInt(totalKcal)} kcal`);
  svgEl.setAttribute("aria-label", `${summaryParts.join(", ")}.`);
}
