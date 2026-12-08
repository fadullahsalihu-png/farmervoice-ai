import { validateReport, CONDITION_IDS } from "./validate.js";
import { queueReport, getQueuedReports, removeQueuedReport, safeLocalStorageGet, safeLocalStorageSet, cacheMapReports } from "./store.js";

const lastReportKey = "fv-last-report-at";
const reportedPhotos = new Map();
const MAX_REPORT_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function makeId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function fingerprintPhoto(blob) {
  if (!crypto.subtle) throw new Error("This browser cannot safely identify this photo for report throttling.");
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function submitReport({ condition, confidence, lat, lng, demo, photo, honeypot, bounds, intervalSeconds }) {
  if (typeof honeypot === "string" && honeypot.length > 0) throw new Error("This report could not be validated.");
  if (!CONDITION_IDS.includes(condition)) throw new Error("This report could not be validated.");
  const payload = validateReport({ condition, confidence, lat, lng, demo }, bounds);
  if (!payload) throw new Error("This report could not be validated.");
  if (!(photo instanceof Blob)) throw new Error("The photo is no longer available for report throttling.");
  const now = Date.now();
  const storedLast = safeLocalStorageGet(lastReportKey);
  const lastSent = storedLast === null ? 0 : Number(storedLast);
  if (!Number.isSafeInteger(lastSent) || lastSent < 0 || lastSent > now + 60000) {
    throw new Error("Saved report throttle data is invalid. Clear this app's local storage before reporting.");
  }
  if (Number.isFinite(lastSent) && now - lastSent < intervalSeconds * 1000) {
    throw new Error("Please wait before sending another community report.");
  }
  const fingerprint = await fingerprintPhoto(photo);
  if (reportedPhotos.has(fingerprint)) throw new Error("A report for this photo has already been sent.");
  const report = { id: makeId(), ...payload, created_at: new Date(now).toISOString() };
  await queueReport(report);
  reportedPhotos.set(fingerprint, now);
  if (!safeLocalStorageSet(lastReportKey, String(now))) {
    await removeQueuedReport(report.id);
    reportedPhotos.delete(fingerprint);
    throw new Error("Local storage is unavailable, so report throttling cannot be enforced.");
  }
  return report;
}

export async function syncQueuedReports(config) {
  if (!navigator.onLine || !config.supabaseUrl || !config.supabaseAnonKey) return { sent: 0, pending: (await getQueuedReports()).length };
  const queue = await getQueuedReports();
  let sent = 0;
  for (const queued of queue) {
    const payload = validateReport(queued, config.regionBounds);
    if (!payload || typeof queued.created_at !== "string" || queued.created_at.length > 50
      || !Number.isFinite(Date.parse(queued.created_at))) {
      console.error("Discarding invalid queued report.");
      await removeQueuedReport(queued.id);
      continue;
    }
    const endpoint = new URL("/rest/v1/reports", config.supabaseUrl);
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: config.supabaseAnonKey,
        Prefer: "return=minimal"
      },
      body: JSON.stringify(payload),
      cache: "no-store"
    });
    if (!response.ok) {
      console.warn("Community report sync failed.", response.status);
      break;
    }
    await removeQueuedReport(queued.id);
    sent += 1;
  }
  return { sent, pending: Math.max(0, queue.length - sent) };
}

export async function fetchRecentReports(config) {
  if (!config.supabaseUrl || !config.supabaseAnonKey) throw new Error("Community reports are not configured.");
  const since = new Date(Date.now() - MAX_REPORT_AGE_MS).toISOString();
  const endpoint = new URL("/rest/v1/reports", config.supabaseUrl);
  endpoint.searchParams.set("select", "id,condition,confidence,lat,lng,created_at,demo");
  endpoint.searchParams.set("created_at", `gte.${since}`);
  endpoint.searchParams.set("order", "created_at.desc");
  const response = await fetch(endpoint, {
    headers: { apikey: config.supabaseAnonKey, Authorization: `Bearer ${config.supabaseAnonKey}` },
    cache: "no-store"
  });
  if (!response.ok) throw new Error(`Could not load community reports (${response.status}).`);
  const raw = await response.json();
  if (!Array.isArray(raw)) throw new Error("Community report response was invalid.");
  const reports = raw.slice(0, 500).flatMap((item) => {
    if (!item || typeof item !== "object" || typeof item.condition !== "string"
      || !CONDITION_IDS.includes(item.condition) || !Number.isFinite(item.confidence)
      || !Number.isFinite(item.lat) || !Number.isFinite(item.lng)
      || typeof item.created_at !== "string" || item.created_at.length > 50
      || !Number.isFinite(Date.parse(item.created_at)) || typeof item.demo !== "boolean"
      || typeof item.id !== "string") return [];
    const validated = validateReport(item, config.regionBounds);
    return validated ? [{ ...validated, id: String(item.id || "").slice(0, 80), created_at: item.created_at, demo: item.demo }] : [];
  });
  await cacheMapReports(reports);
  return reports;
}
