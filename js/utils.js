export function round5(n) {
  return Math.round(n / 5) * 5;
}
export function round25(n) {
  return Math.round(n / 25) * 25;
}
export function round50(n) {
  return Math.round(n / 50) * 50;
}

export function formatInt(n) {
  return Math.round(n).toLocaleString(undefined);
}

export function formatDec(n, digits) {
  return Number(n).toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatQtyNumber(val) {
  const rounded = Math.round(val * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 0.001) {
    return Math.round(rounded).toLocaleString(undefined);
  }
  return rounded.toLocaleString(undefined, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

export function formatQty(val, unit) {
  if (unit === "pièce") return `${formatQtyNumber(val)} ${val > 1.01 ? "pièces" : "pièce"}`;
  if (unit === "tranche") return `${formatQtyNumber(val)} ${val > 1.01 ? "tranches" : "tranche"}`;
  if (unit === "g" && val >= 1000) return `${formatQtyNumber(val / 1000)} kg`;
  if (unit === "ml" && val >= 1000) return `${formatQtyNumber(val / 1000)} L`;
  return `${formatQtyNumber(val)} ${unit}`;
}

export function formatMacrosBadge(m) {
  return `~${formatInt(m.kcal)} kcal · ${m.p}P / ${m.l}L / ${m.g}G`;
}

export function getTodayYmd() {
  const now = new Date();
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isValidCalendarDate(ymd) {
  if (typeof ymd !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, mo, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function addDaysYmd(ymd, deltaDays) {
  const [y, mo, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d + deltaDays));
  const yy = String(dt.getUTCFullYear());
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysYmd(startYmd, endYmd) {
  const [y1, m1, d1] = startYmd.split("-").map(Number);
  const [y2, m2, d2] = endYmd.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function formatBackupDate(iso) {
  if (!iso) return "Dernière sauvegarde : aucune enregistrée";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Dernière sauvegarde : date inconnue";
  return `Dernière sauvegarde : ${d.toLocaleString(undefined, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function parseOptionalBound(val, min, max, label, fieldId = null) {
  if (val === null || val === undefined || String(val).trim() === "") return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) {
    const err = new Error(`${label} hors bornes (${min}–${max}).`);
    if (fieldId) err.fieldId = fieldId;
    throw err;
  }
  return num;
}

export function parseNullableNumber(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === "") return NaN;
  const num = Number(String(raw).replace(",", "."));
  return Number.isFinite(num) ? num : NaN;
}

export function dedupeEntriesById(arr, prefix) {
  const seen = new Set();
  return arr.map((entry, idx) => {
    let id = typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : "";
    if (!id || seen.has(id)) {
      const dt = typeof entry.date === "string" && entry.date ? entry.date : getTodayYmd();
      do {
        id = `${prefix}_${dt}_${idx}_${Math.random().toString(36).slice(2, 7)}`;
      } while (seen.has(id));
    }
    seen.add(id);
    return { ...entry, id };
  });
}
