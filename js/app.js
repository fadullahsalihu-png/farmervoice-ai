import { loadTranslations, setLanguage, getLanguage, translate, applyTranslations } from "./i18n.js";
import { loadModel, predictImage } from "./model.js";
import { playAdvice, stopAudio, configureAudio, preloadAudio } from "./audio.js";
import { clearHistory, getHistory, saveDiagnosis, safeLocalStorageGet, safeLocalStorageSet, saveSetting, getSetting } from "./store.js";
import { confidenceGate, mapClassToAdvice, CONDITION_IDS } from "./validate.js";
import { submitReport, syncQueuedReports } from "./reports.js";
import { showCommunityMap } from "./map.js";

const routes = new Set(["home", "diagnose", "map", "history", "settings", "about"]);
const photoInput = document.getElementById("photo-input");
const preview = document.getElementById("photo-preview");
const configPromise = fetch("config.json").then((response) => {
  if (!response.ok) throw new Error(`Could not load app settings (${response.status}).`);
  return response.json();
});
let config;
let advice = {};
let modelReady = false;
let currentPhoto = null;
let currentPhotoUrl = null;
let currentAdviceId = null;
let currentResult = null;
let installPrompt = null;
let waitingWorker = null;
let cameraRequested = false;

function showMessage(message, isError = false) {
  const element = document.getElementById("app-message");
  element.textContent = message;
  element.hidden = !message;
  element.classList.toggle("error", isError);
}

function showModelStatus(message, isError = false) {
  const element = document.getElementById("model-status");
  element.textContent = message;
  element.hidden = !message;
  element.classList.toggle("error", isError);
}

function navigate(route) {
  const next = routes.has(route) ? route : "home";
  for (const view of document.querySelectorAll("[data-view]")) {
    const active = view.dataset.view === next;
    view.hidden = !active;
    view.classList.toggle("active", active);
  }
  if (location.hash !== `#${next}`) location.hash = next;
  if (next === "history") void renderHistory();
  if (next === "map" && config) void showCommunityMap(config).catch((error) => {
    console.error("Could not display community map.", error);
    showMessage(translate("mapOffline"), true);
  });
  if (next === "map") window.setTimeout(() => window.dispatchEvent(new Event("resize")), 50);
  showMessage("");
}

function applyLanguage(language) {
  setLanguage(language);
  document.getElementById("language-select").value = getLanguage();
  safeLocalStorageSet("fv-language", getLanguage());
  applyTranslations();
  document.getElementById("connection-status").textContent = navigator.onLine ? translate("online") : translate("offline");
  if (currentResult) renderResult(currentResult);
  if (currentAdviceId) preloadAudio([currentAdviceId]);
}

function localized(entry, key) {
  if (!entry) return "";
  const language = getLanguage();
  const localizedText = entry[`${key}_${language}`];
  if (typeof localizedText === "string" && localizedText !== "TODO-HA-REVIEW") return localizedText;
  const english = entry[`${key}_en`] || "";
  return language === "ha" && new URLSearchParams(location.search).has("dev")
    ? `${english} · ${translate("developmentTodo")}`
    : english;
}

function getThreshold() {
  const saved = Number(safeLocalStorageGet("fv-threshold"));
  const configured = Number(config.threshold);
  return Number.isFinite(saved) && saved >= 0.5 && saved <= 0.95
    ? saved
    : Number.isFinite(configured) && configured >= 0.5 && configured <= 0.95 ? configured : 0.8;
}

async function loadConfiguration() {
  config = await configPromise;
  const adviceResponse = await fetch("advice.json");
  if (!adviceResponse.ok) throw new Error(`Could not load advice (${adviceResponse.status}).`);
  advice = await adviceResponse.json();
  configureAudio(config.audioMap || {}, document.getElementById("audio-status"));
  const savedLanguage = safeLocalStorageGet("fv-language");
  applyLanguage(savedLanguage === "ha" ? "ha" : "en");
  const minimumInterval = Number.isFinite(config.reportMinIntervalSeconds) ? config.reportMinIntervalSeconds : 30;
  config.reportMinIntervalSeconds = Math.max(30, Math.min(3600, minimumInterval));
  const thresholdInput = document.getElementById("threshold-input");
  thresholdInput.value = String(getThreshold());
  document.getElementById("threshold-value").textContent = `${Math.round(getThreshold() * 100)}%`;
  const autoPlay = safeLocalStorageGet("fv-auto-play") === "true";
  document.getElementById("auto-play").checked = autoPlay;
  document.getElementById("explainer-button").hidden = !config.explainerUrl;
  try {
    await loadModel(config);
    modelReady = true;
    showModelStatus("");
    preloadAudio(["welcome", "photo_tips"]);
  } catch (error) {
    console.error("On-device model unavailable.", error);
    const message = error instanceof Error && error.message === "unsupported-browser"
      ? translate("unsupported")
      : error instanceof Error && error.message.includes("Model not found")
        ? translate("modelMissing")
        : translate("modelFailed");
    showModelStatus(message, true);
  }
}

function setPhoto(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showMessage(translate("imageInvalid"), true);
    return;
  }
  if (file.size > 15 * 1024 * 1024) {
    showMessage(translate("imageTooLarge"), true);
    return;
  }
  currentPhoto = file;
  if (currentPhotoUrl) URL.revokeObjectURL(currentPhotoUrl);
  currentPhotoUrl = URL.createObjectURL(file);
  preview.src = currentPhotoUrl;
  preview.hidden = false;
  document.getElementById("photo-name").textContent = file.name.slice(0, 100);
  document.getElementById("diagnose-button").disabled = false;
  document.getElementById("diagnose-status").textContent = "";
  document.getElementById("result-card").hidden = true;
  currentAdviceId = null;
  currentResult = null;
  showMessage("");
  navigate("diagnose");
}

function renderResult(result) {
  const entry = advice[result.condition];
  currentAdviceId = result.condition;
  document.getElementById("result-title").textContent = localized(entry, "label");
  document.getElementById("result-confidence").textContent = `${Math.round(result.confidence * 100)}%`;
  document.getElementById("result-timing").textContent = `${translate("diagnosedIn")} ${(result.elapsedMs / 1000).toFixed(1)} s`;
  const steps = document.getElementById("result-steps");
  while (steps.firstChild) steps.removeChild(steps.firstChild);
  const key = `steps_${getLanguage()}`;
  const content = entry && Array.isArray(entry[key]) && !entry[key].includes("TODO-HA-REVIEW")
    ? entry[key]
    : entry && entry.steps_en || [];
  for (const step of content) {
    const listItem = document.createElement("li");
    listItem.textContent = step;
    steps.append(listItem);
  }
  if (getLanguage() === "ha" && new URLSearchParams(location.search).has("dev")
    && (!entry || !Array.isArray(entry[key]) || entry[key].includes("TODO-HA-REVIEW"))) {
    const marker = document.createElement("li");
    marker.textContent = translate("developmentTodo");
    steps.append(marker);
  }
  document.getElementById("result-safety").textContent = localized(entry, "safety");
  document.getElementById("result-card").hidden = false;
}

async function runDiagnosis() {
  if (!currentPhoto) {
    showMessage(translate("noImage"), true);
    return;
  }
  if (!modelReady) {
    showMessage(translate("modelMissing"), true);
    return;
  }
  const button = document.getElementById("diagnose-button");
  button.disabled = true;
  document.getElementById("diagnose-status").textContent = translate("loading");
  try {
    const prediction = await predictImage(currentPhoto);
    const mappedEntry = mapClassToAdvice(prediction.label, config.labelMap, advice);
    if (!mappedEntry) {
      console.error("Model class has no advice mapping:", prediction.label);
      showMessage(`${translate("errorMapping")} (${prediction.label})`, true);
      document.getElementById("diagnose-status").textContent = "";
      return;
    }
    const mappedId = mappedEntry.id;
    const condition = confidenceGate(prediction.confidence, getThreshold(), mappedId);
    if (!advice[condition]) throw new Error(`Missing advice entry for ${condition}.`);
    currentResult = { condition, confidence: prediction.confidence, elapsedMs: prediction.elapsedMs };
    renderResult(currentResult);
    document.getElementById("diagnose-status").textContent = "";
    try {
      await saveDiagnosis({
        condition,
        confidence: prediction.confidence,
        createdAt: Date.now(),
        elapsedMs: Math.max(0, Math.min(600000, prediction.elapsedMs))
      });
    } catch (storageError) {
      console.error("Could not save diagnosis history.", storageError);
      showMessage(translate("storageFailed"), true);
    }
    if (safeLocalStorageGet("fv-auto-play") === "true") await playAdvice(condition);
  } catch (error) {
    console.error("Diagnosis failed.", error);
    const message = error instanceof Error && error.message === "image-too-large"
      ? translate("imageTooLarge")
      : error instanceof Error && error.message === "image-invalid"
        ? translate("imageInvalid")
        : error instanceof Error && /memory|allocation/i.test(error.message)
          ? translate("imageTooLarge")
          : translate("modelFailed");
    showMessage(message, true);
    document.getElementById("diagnose-status").textContent = "";
  } finally {
    button.disabled = false;
  }
}

async function renderHistory() {
  const list = document.getElementById("history-list");
  while (list.firstChild) list.removeChild(list.firstChild);
  try {
    const items = await getHistory();
    for (const item of items) {
      if (!CONDITION_IDS.includes(item.condition)) continue;
      const row = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = localized(advice[item.condition], "label");
      const date = document.createElement("time");
      date.dateTime = new Date(item.createdAt).toISOString();
      date.textContent = new Date(item.createdAt).toLocaleString();
      const confidence = document.createElement("span");
      confidence.textContent = ` · ${Math.round(item.confidence * 100)}%`;
      row.append(title, confidence, date);
      list.append(row);
    }
    if (!items.length) {
      const empty = document.createElement("li");
      empty.textContent = translate("historyEmpty");
      list.append(empty);
    }
  } catch (error) {
    console.error("Could not read diagnosis history.", error);
    showMessage(translate("storageFailed"), true);
  }
}

async function resetForNewFarmer() {
  stopAudio();
  currentPhoto = null;
  currentAdviceId = null;
  currentResult = null;
  if (currentPhotoUrl) URL.revokeObjectURL(currentPhotoUrl);
  currentPhotoUrl = null;
  photoInput.value = "";
  preview.removeAttribute("src");
  preview.hidden = true;
  document.getElementById("photo-name").textContent = "";
  document.getElementById("diagnose-button").disabled = true;
  document.getElementById("diagnose-status").textContent = "";
  document.getElementById("result-card").hidden = true;
  showMessage("");
  try {
    await clearHistory();
  } catch (error) {
    console.error("Could not clear previous farmer's history.", error);
    showMessage(translate("storageFailed"), true);
  }
  navigate("home");
}

function toRoundedLocation(position) {
  const bounds = config.regionBounds;
  const lat = Math.round(position.coords.latitude * 100) / 100;
  const lng = Math.round(position.coords.longitude * 100) / 100;
  return {
    lat: Math.min(bounds.latMax, Math.max(bounds.latMin, lat)),
    lng: Math.min(bounds.lngMax, Math.max(bounds.lngMin, lng))
  };
}

async function queueCommunityReport(location) {
  if (!currentResult || !currentPhoto) return;
  try {
    await submitReport({
      condition: currentResult.condition,
      confidence: currentResult.confidence,
      lat: location ? location.lat : null,
      lng: location ? location.lng : null,
      demo: false,
      photo: currentPhoto,
      honeypot: document.getElementById("report-honeypot").value,
      bounds: config.regionBounds,
      intervalSeconds: config.reportMinIntervalSeconds
    });
    document.getElementById("report-dialog").close();
    showMessage(translate("reportQueued"));
    void playAdvice("report_sent");
    try {
      await syncQueuedReports(config);
    } catch (syncError) {
      console.warn("Queued community report will retry later.", syncError);
    }
  } catch (error) {
    console.error("Could not queue community report.", error);
    showMessage(error instanceof Error ? error.message.slice(0, 240) : translate("reportFailed"), true);
  }
}

function bindEvents() {
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-route], [data-action]") : null;
    if (!target) return;
    if (target.dataset.route) navigate(target.dataset.route);
    if (target.dataset.action === "camera" || target.dataset.action === "choose") {
      cameraRequested = target.dataset.action === "camera";
      if (cameraRequested) photoInput.setAttribute("capture", "environment");
      else photoInput.removeAttribute("capture");
      photoInput.click();
    }
    if (target.dataset.action === "new-farmer") void resetForNewFarmer();
  });
  photoInput.addEventListener("change", () => {
    cameraRequested = false;
    setPhoto(photoInput.files && photoInput.files[0]);
  });
  photoInput.addEventListener("cancel", () => {
    if (cameraRequested) showMessage(translate("cameraDenied"), true);
    cameraRequested = false;
  });
  document.getElementById("diagnose-button").addEventListener("click", () => void runDiagnosis());
  document.getElementById("language-select").addEventListener("change", (event) => applyLanguage(event.target.value));
  document.getElementById("audio-play").addEventListener("click", () => {
    if (currentAdviceId) void playAdvice(currentAdviceId);
  });
  document.getElementById("audio-stop").addEventListener("click", stopAudio);
  for (const [elementId, audioId] of [["welcome-audio", "welcome"], ["photo-tips-audio", "photo_tips"], ["safety-audio", "safety"]]) {
    document.getElementById(elementId).addEventListener("click", async () => {
      if (!await playAdvice(audioId)) showMessage(translate("audioUnavailable"), true);
    });
  }
  document.getElementById("report-button").addEventListener("click", () => {
    if (currentResult && ["not_sure", "not_a_leaf"].includes(currentResult.condition)) {
      showMessage(translate("reportInvalid"), true);
      return;
    }
    document.getElementById("report-dialog").showModal();
  });
  document.getElementById("skip-location").addEventListener("click", () => void queueCommunityReport(null));
  document.getElementById("share-location").addEventListener("click", () => {
    if (!navigator.geolocation) {
      showMessage(translate("geolocationDenied"), true);
      void queueCommunityReport(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => void queueCommunityReport(toRoundedLocation(position)),
      () => {
        showMessage(translate("geolocationDenied"));
        void queueCommunityReport(null);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  });
  document.getElementById("clear-history").addEventListener("click", async () => {
    if (!window.confirm(translate("confirmClear"))) return;
    try {
      await clearHistory();
      await renderHistory();
      showMessage(translate("historyCleared"));
    } catch (error) {
      console.error("Could not clear history.", error);
      showMessage(translate("storageFailed"), true);
    }
  });
  const threshold = document.getElementById("threshold-input");
  threshold.addEventListener("input", () => {
    const value = Number(threshold.value);
    document.getElementById("threshold-value").textContent = `${Math.round(value * 100)}%`;
    safeLocalStorageSet("fv-threshold", String(value));
  });
  document.getElementById("auto-play").addEventListener("change", (event) => {
    safeLocalStorageSet("fv-auto-play", String(event.target.checked));
  });
  for (const id of ["install-button", "install-button-settings"]) {
    document.getElementById(id).addEventListener("click", async () => {
      if (!installPrompt) return;
      await installPrompt.prompt();
      installPrompt = null;
      document.getElementById("install-button").hidden = true;
      document.getElementById("install-button-settings").hidden = true;
    });
  }
  document.getElementById("reload-button").addEventListener("click", () => {
    if (waitingWorker) waitingWorker.postMessage("SKIP_WAITING");
    else location.reload();
  });
  document.getElementById("explainer-button").addEventListener("click", () => void askExplainer());
  window.addEventListener("online", () => {
    document.getElementById("connection-status").textContent = translate("online");
    void syncQueuedReports(config || {});
  });
  window.addEventListener("offline", () => {
    document.getElementById("connection-status").textContent = translate("offline");
  });
  window.addEventListener("hashchange", () => {
    const route = location.hash.slice(1);
    const view = routes.has(route) ? route : "home";
    for (const section of document.querySelectorAll("[data-view]")) {
      const active = section.dataset.view === view;
      section.hidden = !active;
      section.classList.toggle("active", active);
    }
    if (view === "history") void renderHistory();
    if (view === "map" && config) void showCommunityMap(config);
  });
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    document.getElementById("install-button").hidden = false;
    document.getElementById("install-button-settings").hidden = false;
  });
}

async function askExplainer() {
  const answer = document.getElementById("explainer-answer");
  answer.textContent = "";
  if (!config.explainerUrl || !navigator.onLine) {
    answer.textContent = localized(advice[currentAdviceId], "label");
    return;
  }
  const endpoint = new URL(config.explainerUrl, location.href);
  if (endpoint.protocol !== "https:" || !config.supabaseUrl || endpoint.origin !== new URL(config.supabaseUrl).origin) {
    answer.textContent = translate("limits");
    return;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ condition: currentAdviceId }), signal: controller.signal });
    if (!response.ok) throw new Error(`Explainer request failed (${response.status}).`);
    answer.textContent = (await response.text()).slice(0, 2000);
  } catch (error) {
    console.warn("Explainer unavailable; showing reviewed advice.", error);
    answer.textContent = localized(advice[currentAdviceId], "label");
  } finally {
    clearTimeout(timer);
  }
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register("sw.js", { scope: "./" });
    if (registration.waiting && navigator.serviceWorker.controller) {
      waitingWorker = registration.waiting;
      document.getElementById("update-banner").hidden = false;
    }
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) {
          waitingWorker = registration.waiting;
          document.getElementById("update-banner").hidden = false;
        }
      });
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (waitingWorker) location.reload();
    });
  } catch (error) {
    console.error("Service worker registration failed.", error);
    showMessage("Offline support could not be enabled.", true);
  }
}

async function start() {
  bindEvents();
  try {
    await loadTranslations();
    applyLanguage(safeLocalStorageGet("fv-language") === "ha" ? "ha" : "en");
    await loadConfiguration();
  } catch (error) {
    console.error("App startup failed.", error);
    showMessage(error instanceof Error ? error.message : translate("modelFailed"), true);
  }
  const route = location.hash.slice(1);
  navigate(routes.has(route) ? route : "home");
  document.getElementById("connection-status").textContent = navigator.onLine ? translate("online") : translate("offline");
  await registerServiceWorker();
  void syncQueuedReports(config || {}).catch((error) => console.warn("Queued reports could not sync.", error));
}

start();
