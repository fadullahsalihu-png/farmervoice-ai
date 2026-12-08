import { loadModel, predictImage } from "./model.js";
import { confidenceGate, mapClassToAdvice } from "./validate.js";

let csvRows = [];
const runButton = document.getElementById("run-evaluation");
const status = document.getElementById("evaluation-status");

function showMetric(label, value) {
  const summary = document.getElementById("evaluation-summary");
  const term = document.createElement("dt");
  term.textContent = label;
  const description = document.createElement("dd");
  description.textContent = value;
  summary.append(term, description);
}

function drawConfusionTable(labels, matrix) {
  const table = document.getElementById("confusion-table");
  const head = table.querySelector("thead");
  const body = table.querySelector("tbody");
  while (head.firstChild) head.removeChild(head.firstChild);
  while (body.firstChild) body.removeChild(body.firstChild);
  const header = document.createElement("tr");
  for (const title of ["Actual \\ Predicted", ...labels]) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = title;
    header.append(cell);
  }
  head.append(header);
  for (const actual of labels) {
    const row = document.createElement("tr");
    const name = document.createElement("th");
    name.scope = "row";
    name.textContent = actual;
    row.append(name);
    for (const predicted of labels) {
      const cell = document.createElement("td");
      cell.textContent = String(matrix.get(`${actual}\u0000${predicted}`) || 0);
      row.append(cell);
    }
    body.append(row);
  }
}

async function runEvaluation() {
  runButton.disabled = true;
  status.textContent = "Loading model and test manifest…";
  csvRows = [];
  document.getElementById("download-csv").disabled = true;
  const summary = document.getElementById("evaluation-summary");
  while (summary.firstChild) summary.removeChild(summary.firstChild);
  try {
    const [configResponse, adviceResponse, manifestResponse] = await Promise.all([
      fetch("config.json"),
      fetch("advice.json"),
      fetch("test-manifest.json")
    ]);
    if (!configResponse.ok || !adviceResponse.ok || !manifestResponse.ok) {
      throw new Error("Could not load configuration, advice, or test-manifest.json. Add the developer test data files.");
    }
    const config = await configResponse.json();
    const advice = await adviceResponse.json();
    const manifest = await manifestResponse.json();
    if (!Array.isArray(manifest) || manifest.length === 0) throw new Error("The test manifest must contain at least one test image.");
    await loadModel(config);
    const labels = [...new Set([...Object.values(config.labelMap || {}), "not_sure"])];
    const matrix = new Map();
    let correct = 0;
    let notSureCount = 0;
    let totalMilliseconds = 0;
    let completed = 0;
    const evaluatedRows = [];
    for (const testCase of manifest) {
      if (!testCase || typeof testCase.file !== "string" || typeof testCase.label !== "string"
        || testCase.file.startsWith("/") || testCase.file.includes("..") || /^[a-z]+:/i.test(testCase.file)) {
        throw new Error("The test manifest contains an invalid relative path or label.");
      }
      const imageResponse = await fetch(`test-images/${testCase.file}`);
      if (!imageResponse.ok) throw new Error(`Test image is missing: ${testCase.file}`);
      const image = await imageResponse.blob();
      const rawLabel = testCase.label;
      const expected = config.labelMap[rawLabel] || rawLabel;
      const result = await predictImage(image);
      const mapped = mapClassToAdvice(result.label, config.labelMap, advice);
      if (!mapped) throw new Error(`No advice mapping for model label: ${result.label}`);
      const condition = confidenceGate(result.confidence, config.threshold, mapped.id);
      if (condition === "not_sure") notSureCount += 1;
      const predicted = condition;
      if (predicted === expected) correct += 1;
      const key = `${expected}\u0000${predicted}`;
      matrix.set(key, (matrix.get(key) || 0) + 1);
      totalMilliseconds += result.elapsedMs;
      completed += 1;
      const row = { image: testCase.file, actual: expected, predicted, confidence: result.confidence, elapsedMs: result.elapsedMs };
      evaluatedRows.push(row);
      csvRows.push([row.image, row.actual, row.predicted, row.confidence.toFixed(5), row.elapsedMs.toFixed(2)]);
      status.textContent = `Evaluated ${completed} of ${manifest.length} images…`;
    }
    if (!labels.includes("not_a_leaf")) labels.push("not_a_leaf");
    drawConfusionTable(labels, matrix);
    showMetric("Images evaluated", String(completed));
    showMetric("Overall accuracy", `${(correct / completed * 100).toFixed(1)}%`);
    showMetric("Average model time", `${(totalMilliseconds / completed / 1000).toFixed(2)} s/image`);
    showMetric("Sent to not sure", `${(notSureCount / completed * 100).toFixed(1)}%`);
    csvRows.unshift(["image", "actual", "predicted", "confidence", "elapsed_ms"]);
    document.getElementById("download-csv").disabled = false;
    status.textContent = `Evaluation complete: ${evaluatedRows.length} images.`;
  } catch (error) {
    console.error("Evaluation failed.", error);
    status.textContent = error instanceof Error ? error.message : "Evaluation failed.";
  } finally {
    runButton.disabled = false;
  }
}

runButton.addEventListener("click", () => void runEvaluation());
document.getElementById("download-csv").addEventListener("click", () => {
  if (!csvRows.length) return;
  const csv = csvRows.map((row) => row.map((field) => `"${String(field).replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "farmervoice-evaluation.csv";
  anchor.click();
  URL.revokeObjectURL(url);
});
