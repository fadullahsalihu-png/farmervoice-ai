import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  confidenceGate,
  mapClassToAdvice,
  roundCoordinate,
  clampCoordinates,
  validateReport,
  i18nKeysComplete
} from "../js/validate.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const checks = [];
const skipDirectories = new Set([".git", "node_modules"]);
const skipSourceDirectories = new Set(["vendor"]);

function fail(message) {
  errors.push(message);
}

function pass(message) {
  checks.push(message);
}

function walk(directory, relative = "") {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (skipDirectories.has(entry.name)) continue;
      files.push(...walk(path.join(directory, entry.name), path.join(relative, entry.name)));
    } else {
      files.push(path.join(relative, entry.name));
    }
  }
  return files;
}

const files = walk(root);
const required = [
  "index.html", "evaluate.html", "tests.html", "manifest.webmanifest", "sw.js", "config.json",
  "advice.json", "i18n.json", "css/styles.css", "js/app.js", "js/model.js", "js/audio.js",
  "js/store.js", "js/reports.js", "js/map.js", "js/i18n.js", "js/validate.js", "vendor/tf.min.js",
  "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css", "icons/icon.svg", "icons/icon-192.png",
  "icons/icon-512.png", "icons/icon-maskable-512.png", "scripts/check.mjs", "supabase/schema.sql",
  "package.json", "README.md", ".nojekyll", ".gitignore", "js/storage.js", "js/tests.js",
  "js/evaluate.js", "js/tf-bootstrap.js", "scripts/make-icons.mjs"
];
for (const filename of required) {
  if (!fs.existsSync(path.join(root, filename))) fail(`Required file is missing: ${filename}`);
}

const jsonFiles = files.filter((filename) => filename.endsWith(".json") || filename.endsWith(".webmanifest"));
const parsedJson = new Map();
for (const filename of jsonFiles) {
  try {
    parsedJson.set(filename, JSON.parse(fs.readFileSync(path.join(root, filename), "utf8")));
  } catch (error) {
    fail(`Invalid JSON in ${filename}: ${error.message}`);
  }
}
if (parsedJson.has("i18n.json")) {
  if (i18nKeysComplete(parsedJson.get("i18n.json"))) pass("English and Hausa keys match");
  else fail("i18n.json English and Hausa keys differ");
  const translations = parsedJson.get("i18n.json");
  for (const filename of files.filter((entry) => entry.endsWith(".html"))) {
    const html = fs.readFileSync(path.join(root, filename), "utf8");
    for (const match of html.matchAll(/\bdata-i18n=["']([^"']+)["']/g)) {
      if (!Object.hasOwn(translations.en, match[1]) || !Object.hasOwn(translations.ha, match[1])) {
        fail(`Missing translation key "${match[1]}" used by ${filename}`);
      }
    }
  }
}

const config = parsedJson.get("config.json");
const advice = parsedJson.get("advice.json");
const schemaPath = path.join(root, "supabase/schema.sql");
if (fs.existsSync(schemaPath)) {
  const schema = fs.readFileSync(schemaPath, "utf8");
  if (/GRANT\s+[^;]*\bINSERT\b[^;]*\bTO\s+anon\b/i.test(schema)
    || /CREATE\s+POLICY\b[^;]*\bFOR\s+INSERT\b[^;]*\bTO\s+anon\b/i.test(schema)
    || /WITH\s+CHECK\s*\(\s*true\s*\)/i.test(schema)) {
    fail("Supabase schema must not grant unchecked direct INSERT to anon");
  } else if (/REVOKE\s+INSERT\b[^;]*\bFROM\s+anon\b/i.test(schema)) {
    pass("Anonymous direct report inserts are disabled");
  } else {
    fail("Supabase schema must explicitly revoke anonymous INSERT");
  }
}
const reportsPath = path.join(root, "js/reports.js");
if (fs.existsSync(reportsPath)) {
  const reportsSource = fs.readFileSync(reportsPath, "utf8");
  if (/method:\s*["']POST["']/i.test(reportsSource)) {
    fail("Static client must not POST queued community reports directly to Supabase");
  } else {
    pass("Static client does not submit reports directly to Supabase");
  }
}
if (config && advice && fs.existsSync(path.join(root, "model/metadata.json"))) {
  const metadata = JSON.parse(fs.readFileSync(path.join(root, "model/metadata.json"), "utf8"));
  const labels = metadata.labels || metadata.class_labels;
  if (!Array.isArray(labels)) fail("model/metadata.json has no labels or class_labels array");
  else {
    for (const label of labels) {
      const id = config.labelMap && config.labelMap[label];
      if (typeof id !== "string" || !Object.hasOwn(advice, id)) fail(`Model label has no mapped advice entry: ${label}`);
    }
    if (labels.every((label) => typeof config.labelMap[label] === "string" && Object.hasOwn(advice, config.labelMap[label]))) {
      pass("Every model label maps to advice");
    }
  }
} else {
  pass("Model label mapping check skipped: model/metadata.json is not present");
}

const sw = fs.existsSync(path.join(root, "sw.js")) ? fs.readFileSync(path.join(root, "sw.js"), "utf8") : "";
const precacheMatch = sw.match(/const PRECACHE = \[([\s\S]*?)\];/);
if (!precacheMatch) fail("Could not find the service-worker PRECACHE list");
else {
  const precache = [...precacheMatch[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  for (const filename of precache) {
    if (filename.startsWith("/") || filename.includes("..")) fail(`Service-worker path must be relative: ${filename}`);
    else if (!fs.existsSync(path.join(root, filename))) fail(`Precached file is missing: ${filename}`);
  }
  if (precache.length) pass(`All ${precache.length} service-worker precache files exist`);
}

const packageJson = parsedJson.get("package.json");
if (!packageJson || packageJson.scripts?.serve !== "python3 -m http.server 8080"
  || packageJson.scripts?.check !== "node scripts/check.mjs") {
  fail("package.json must define the required serve and check scripts");
} else {
  pass("npm serve/check scripts are configured");
}

const forbiddenPatterns = [
  ["innerHTML", /inner\s*\.\s*HTML/i],
  ["eval(", /eval\s*\(/i],
  ["http://", /http:\s*\/\//i],
  ["CDN URL", /(?:cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.com|fonts\.googleapis\.com)/i]
];
const sourceFiles = files.filter((filename) => /\.(?:html|js|mjs)$/i.test(filename)
  && filename !== path.join("scripts", "check.mjs")
  && ![...skipSourceDirectories].some((directory) => filename.startsWith(`${directory}${path.sep}`)));
for (const filename of sourceFiles) {
  const content = fs.readFileSync(path.join(root, filename), "utf8");
  for (const [description, pattern] of forbiddenPatterns) {
    if (pattern.test(content)) fail(`${description} is forbidden in authored source: ${filename}`);
  }
}
if (sourceFiles.length) pass(`Security source scan passed for ${sourceFiles.length} authored HTML/JS files (checker and vendored libraries excluded)`);

for (const filename of ["index.html", "tests.html", "evaluate.html"]) {
  if (!fs.existsSync(path.join(root, filename))) continue;
  const content = fs.readFileSync(path.join(root, filename), "utf8");
  for (const match of content.matchAll(/\b(?:src|href)=["']([^"']+)["']/gi)) {
    const target = match[1];
    if (/^(?:\/|[a-z][a-z0-9+.-]*:)/i.test(target) && !target.startsWith("#")) {
      fail(`HTML asset path must be relative in ${filename}: ${target}`);
    }
  }
}
if (config && (typeof config.modelPath !== "string" || config.modelPath.startsWith("/") || /^[a-z]+:/i.test(config.modelPath))) {
  fail("config.json modelPath must be relative");
}

assert.equal(confidenceGate(0.79, 0.8, "early_blight"), "not_sure");
assert.equal(confidenceGate(0.9, 0.8, "not_a_leaf"), "not_a_leaf");
assert.equal(mapClassToAdvice("leaf", { leaf: "healthy" }, { healthy: { id: "healthy" } }).id, "healthy");
assert.equal(roundCoordinate(12.345), 12.35);
assert.deepEqual(clampCoordinates(9, 10.126, { latMin: 10, latMax: 13.5, lngMin: 7, lngMax: 10 }), { lat: 10, lng: 10 });
assert.equal(validateReport({ condition: "healthy", confidence: 1.1, lat: null, lng: null, demo: false }, config.regionBounds), null);
if (!i18nKeysComplete(parsedJson.get("i18n.json"))) fail("Unit assertion failed: i18n keys must match");
pass("Focused validation-helper assertions passed");

for (const result of checks) console.log(`PASS: ${result}`);
for (const error of errors) console.error(`FAIL: ${error}`);
console.log(`\n${checks.length} checks passed; ${errors.length} failures.`);
if (errors.length) process.exitCode = 1;
