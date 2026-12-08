import {
  confidenceGate,
  mapClassToAdvice,
  roundCoordinate,
  clampCoordinates,
  validateReport,
  i18nKeysComplete
} from "./validate.js";

const results = document.getElementById("test-results");
const summary = document.getElementById("test-summary");
let passed = 0;
let failed = 0;

function assertEqual(actual, expected, message) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message);
}

function test(name, assertion) {
  const item = document.createElement("li");
  try {
    assertion();
    item.textContent = `PASS: ${name}`;
    passed += 1;
  } catch (error) {
    item.textContent = `FAIL: ${name} — ${error instanceof Error ? error.message : "assertion failed"}`;
    failed += 1;
  }
  results.append(item);
}

test("confidence gate rejects low or invalid confidence", () => {
  assertEqual(confidenceGate(0.79, 0.8, "early_blight"), "not_sure", "low confidence must be not_sure");
  assertEqual(confidenceGate(NaN, 0.8, "healthy"), "not_sure", "invalid confidence must be not_sure");
});
test("confidence gate identifies a non-leaf class", () => {
  assertEqual(confidenceGate(0.99, 0.8, "not_a_leaf"), "not_a_leaf", "not_a_leaf must remain gated");
});
test("class mapping resolves only an existing advice id", () => {
  const advice = { early_blight: { id: "early_blight" } };
  assertEqual(mapClassToAdvice("Early blight", { "Early blight": "early_blight" }, advice), advice.early_blight, "known class should map");
  assertEqual(mapClassToAdvice("Unknown", {}, advice), null, "unknown class must not map");
});
test("coordinates round and clamp to region bounds", () => {
  assertEqual(roundCoordinate(12.345), 12.35, "coordinates use two decimal places");
  assertEqual(clampCoordinates(9, 10.126, { latMin: 10, latMax: 13.5, lngMin: 7, lngMax: 10 }), { lat: 10, lng: 10 }, "coordinates must be rounded and clamped");
});
test("report validation rejects unsafe fields and permits omitted location", () => {
  const bounds = { latMin: 10, latMax: 13.5, lngMin: 7, lngMax: 10 };
  assertEqual(validateReport({ condition: "not_sure", confidence: 1, lat: null, lng: null, demo: false }, bounds), null, "not_sure is not reportable");
  assertEqual(validateReport({ condition: "healthy", confidence: 1.1, lat: null, lng: null, demo: false }, bounds), null, "confidence must be bounded");
  assertEqual(validateReport({ condition: "healthy", confidence: 0.8, lat: null, lng: null, demo: false }, bounds).lat, null, "location may be omitted");
});
test("English and Hausa translation keys match", async () => {
  const response = await fetch("i18n.json");
  if (!response.ok) throw new Error("translation file unavailable");
  assertEqual(i18nKeysComplete(await response.json()), true, "translation key sets must match");
});

summary.textContent = `${passed} passed; ${failed} failed.`;
summary.classList.toggle("error", failed > 0);
