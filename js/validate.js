export const CONDITION_IDS = Object.freeze([
  "healthy",
  "early_blight",
  "late_blight",
  "septoria",
  "leaf_miner",
  "yellow_curl",
  "not_a_leaf",
  "not_sure"
]);

export function confidenceGate(confidence, threshold, conditionId) {
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1
    || !Number.isFinite(threshold) || threshold < 0 || threshold > 1) return "not_sure";
  if (conditionId === "not_a_leaf") return "not_a_leaf";
  if (!CONDITION_IDS.includes(conditionId) || confidence < threshold) return "not_sure";
  return conditionId;
}

export function mapClassToAdvice(label, labelMap, advice) {
  if (!label || !labelMap || typeof labelMap !== "object") return null;
  const id = labelMap[label];
  return typeof id === "string" && advice && Object.prototype.hasOwnProperty.call(advice, id)
    ? advice[id]
    : null;
}

export function roundCoordinate(value) {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

export function clampCoordinates(lat, lng, bounds) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !bounds) return null;
  return {
    lat: Math.min(bounds.latMax, Math.max(bounds.latMin, roundCoordinate(lat))),
    lng: Math.min(bounds.lngMax, Math.max(bounds.lngMin, roundCoordinate(lng)))
  };
}

export function validateReport(report, bounds) {
  if (!report || typeof report !== "object" || !CONDITION_IDS.includes(report.condition)) return null;
  if (report.condition === "not_a_leaf" || report.condition === "not_sure") return null;
  if (!Number.isFinite(report.confidence) || report.confidence < 0 || report.confidence > 1) return null;
  if (typeof report.demo !== "boolean") return null;
  if (report.lat === null && report.lng === null) {
    return { condition: report.condition, confidence: report.confidence, lat: null, lng: null, demo: report.demo };
  }
  const coordinates = clampCoordinates(report.lat, report.lng, bounds);
  if (!coordinates) return null;
  return { condition: report.condition, confidence: report.confidence, ...coordinates, demo: report.demo };
}

export function i18nKeysComplete(translations) {
  if (!translations || !translations.en || !translations.ha) return false;
  const en = Object.keys(translations.en).sort();
  const ha = Object.keys(translations.ha).sort();
  return en.length === ha.length && en.every((key, index) => key === ha[index]);
}
