import { safeLocalStorageGet, safeLocalStorageSet, safeLocalStorageRemove } from "./storage.js";
import { CONDITION_IDS, validateReport } from "./validate.js";

const DB_NAME = "farmervoice-ai";
const DB_VERSION = 1;
let dbPromise;

function openDatabase() {
  if (!("indexedDB" in window)) return Promise.reject(new Error("IndexedDB is unavailable."));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("history")) {
        database.createObjectStore("history", { keyPath: "id", autoIncrement: true });
      }
      if (!database.objectStoreNames.contains("reportQueue")) {
        database.createObjectStore("reportQueue", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("settings")) {
        database.createObjectStore("settings", { keyPath: "key" });
      }
      if (!database.objectStoreNames.contains("mapCache")) {
        database.createObjectStore("mapCache", { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error("Could not open local storage."));
    };
    request.onblocked = () => reject(new Error("Local storage is blocked by another open app version."));
  });
  return dbPromise;
}

async function requestStore(storeName, mode, action) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    let request;
    let result;
    try {
      request = action(store);
    } catch (error) {
      reject(error);
      return;
    }
    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => reject(request.error || new Error("Local database request failed."));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error("Local database transaction failed."));
    transaction.onabort = () => reject(transaction.error || new Error("Local database transaction failed."));
  });
}

export async function saveDiagnosis(entry) {
  await requestStore("history", "readwrite", (store) => store.add(entry));
  const all = await getHistory();
  if (all.length > 20) {
    await requestStore("history", "readwrite", (store) => store.clear());
    for (const oldEntry of all.slice(0, 20)) {
      await requestStore("history", "readwrite", (store) => store.add(oldEntry));
    }
  }
}

export async function getHistory() {
  const entries = await requestStore("history", "readonly", (store) => store.getAll());
  return Array.isArray(entries)
    ? entries.filter((entry) => entry && CONDITION_IDS.includes(entry.condition)
      && Number.isFinite(entry.confidence) && entry.confidence >= 0 && entry.confidence <= 1
      && Number.isFinite(entry.createdAt) && entry.createdAt >= 0 && entry.createdAt <= Date.now() + 60000)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20)
    : [];
}

export async function clearHistory() {
  return requestStore("history", "readwrite", (store) => store.clear());
}

export async function queueReport(report) {
  return requestStore("reportQueue", "readwrite", (store) => store.put(report));
}

export async function getQueuedReports() {
  const entries = await requestStore("reportQueue", "readonly", (store) => store.getAll());
  return Array.isArray(entries) ? entries.filter((entry) => entry && typeof entry.id === "string"
    && typeof entry.created_at === "string" && entry.created_at.length <= 50
    && Number.isFinite(Date.parse(entry.created_at))
    && validateReport(entry, { latMin: 10, latMax: 13.5, lngMin: 7, lngMax: 10 })) : [];
}

export async function removeQueuedReport(id) {
  return requestStore("reportQueue", "readwrite", (store) => store.delete(id));
}

export async function cacheMapReports(reports) {
  const database = await openDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction("mapCache", "readwrite");
    const store = transaction.objectStore("mapCache");
    store.clear();
    for (const report of reports) store.put(report);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Could not cache map reports."));
    transaction.onabort = () => reject(transaction.error || new Error("Could not cache map reports."));
  });
}

export async function getCachedMapReports() {
  const entries = await requestStore("mapCache", "readonly", (store) => store.getAll());
  if (!Array.isArray(entries)) return [];
  const earliest = Date.now() - 14 * 24 * 60 * 60 * 1000;
  return entries.flatMap((entry) => {
    if (!entry || typeof entry.created_at !== "string" || entry.created_at.length > 50
      || !Number.isFinite(Date.parse(entry.created_at)) || Date.parse(entry.created_at) < earliest
      || typeof entry.id !== "string" || entry.id.length > 80 || typeof entry.demo !== "boolean") return [];
    const report = validateReport(entry, { latMin: 10, latMax: 13.5, lngMin: 7, lngMax: 10 });
    return report ? [{ ...report, id: entry.id, created_at: entry.created_at }] : [];
  });
}

export async function saveSetting(key, value) {
  return requestStore("settings", "readwrite", (store) => store.put({ key, value }));
}

export async function getSetting(key) {
  return requestStore("settings", "readonly", (store) => store.get(key));
}

export { safeLocalStorageGet, safeLocalStorageSet, safeLocalStorageRemove };
