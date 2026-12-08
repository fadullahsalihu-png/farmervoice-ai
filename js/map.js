import { getCachedMapReports } from "./store.js";
import { fetchRecentReports } from "./reports.js";
import { translate } from "./i18n.js";

const colors = Object.freeze({
  healthy: "#287347",
  early_blight: "#a65a20",
  late_blight: "#9b2525",
  septoria: "#69459b",
  leaf_miner: "#266992",
  yellow_curl: "#8a6c12"
});

let leafletMap = null;
let markers = null;

function clearList(element) {
  while (element.firstChild) element.removeChild(element.firstChild);
}

function renderList(element, reports) {
  clearList(element);
  for (const report of reports) {
    const item = document.createElement("li");
    const label = document.createElement("strong");
    label.textContent = report.condition.replaceAll("_", " ");
    item.append(label);
    if (report.demo) {
      const demo = document.createElement("span");
      demo.className = "demo-label";
      demo.textContent = ` · ${translate("demoData")}`;
      item.append(demo);
    }
    if (report.lat !== null && report.lng !== null) {
      const location = document.createElement("span");
      location.textContent = ` · ${report.lat.toFixed(2)}, ${report.lng.toFixed(2)}`;
      item.append(location);
    }
    const date = document.createElement("time");
    date.dateTime = report.created_at || "";
    const parsedDate = Date.parse(report.created_at);
    date.textContent = Number.isFinite(parsedDate) ? ` · ${new Date(parsedDate).toLocaleDateString()}` : "";
    item.append(date);
    element.append(item);
  }
}

function ensureMap(center) {
  const element = document.getElementById("map");
  if (!window.L || !element) return null;
  if (!leafletMap) {
    leafletMap = window.L.map(element).setView(center, 8);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(leafletMap);
    markers = window.L.layerGroup().addTo(leafletMap);
  } else {
    leafletMap.setView(center, 8);
    markers.clearLayers();
  }
  return leafletMap;
}

function renderMarkers(map, reports) {
  if (!map || !markers || !window.L) return;
  for (const report of reports) {
    if (!Number.isFinite(report.lat) || !Number.isFinite(report.lng)) continue;
    const marker = window.L.circleMarker([report.lat, report.lng], {
      radius: 9,
      color: colors[report.condition] || "#435146",
      fillOpacity: 0.8
    });
    const content = document.createElement("span");
    content.textContent = `${report.condition.replaceAll("_", " ")}${report.demo ? ` · ${translate("demoData")}` : ""}`;
    marker.bindPopup(content);
    markers.addLayer(marker);
  }
}

export async function showCommunityMap(config) {
  const message = document.getElementById("map-message");
  const list = document.getElementById("map-list");
  const center = Array.isArray(config.mapCenter) && config.mapCenter.length === 2 ? config.mapCenter : [12.0022, 8.592];
  if (!navigator.onLine || !config.supabaseUrl || !config.supabaseAnonKey) {
    if (message) message.textContent = !navigator.onLine ? translate("mapOffline") : translate("mapNotConfigured");
    const cached = await getCachedMapReports();
    renderList(list, cached);
    const map = ensureMap(center);
    if (map) {
      map.invalidateSize();
      renderMarkers(map, cached);
    }
    return;
  }
  try {
    const reports = await fetchRecentReports(config);
    renderList(list, reports);
    if (message) message.textContent = "";
    const map = ensureMap(center);
    if (map) {
      map.invalidateSize();
      renderMarkers(map, reports);
    }
  } catch (error) {
    console.warn("Could not load live community reports.", error);
    const cached = await getCachedMapReports();
    renderList(list, cached);
    if (message) message.textContent = translate("mapOffline");
    const map = ensureMap(center);
    if (map) {
      map.invalidateSize();
      renderMarkers(map, cached);
    }
  }
}
