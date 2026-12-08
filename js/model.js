const INPUT_SIZE = 224;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 6000;

let model = null;
let labels = [];

export function getModelLabels() {
  return [...labels];
}

export async function loadModel(config) {
  if (!window.tf || typeof window.tf.setBackend !== "function" || typeof createImageBitmap !== "function") {
    throw new Error("unsupported-browser");
  }
  const webglReady = await window.tf.setBackend("webgl");
  if (!webglReady) {
    const cpuReady = await window.tf.setBackend("cpu");
    if (!cpuReady) throw new Error("TensorFlow.js could not start its WebGL or CPU backend.");
  }
  await window.tf.ready();
  const metadataResponse = await fetch("model/metadata.json");
  if (!metadataResponse.ok) throw new Error("Model not found. Add model/model.json, model/metadata.json, and model/weights.bin.");
  const metadata = await metadataResponse.json();
  labels = Array.isArray(metadata.labels) ? metadata.labels : metadata.class_labels;
  if (!Array.isArray(labels) || !labels.every((label) => typeof label === "string")) {
    throw new Error("Model metadata does not contain valid class labels.");
  }
  model = await window.tf.loadLayersModel(config.modelPath);
  window.tf.tidy(() => {
    model.predict(window.tf.zeros([1, INPUT_SIZE, INPUT_SIZE, 3]));
  });
  return labels;
}

async function imageToCanvas(file) {
  if (!(file instanceof Blob) || file.size === 0) throw new Error("image-invalid");
  if (file.size > MAX_FILE_BYTES) throw new Error("image-too-large");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("image-invalid");
  }
  try {
    if (bitmap.width > MAX_IMAGE_DIMENSION || bitmap.height > MAX_IMAGE_DIMENSION) {
      throw new Error("image-too-large");
    }
    const canvas = document.createElement("canvas");
    canvas.width = INPUT_SIZE;
    canvas.height = INPUT_SIZE;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("image-invalid");
    context.drawImage(bitmap, 0, 0, INPUT_SIZE, INPUT_SIZE);
    return canvas;
  } finally {
    bitmap.close();
  }
}

export async function predictImage(file) {
  if (!model) throw new Error("model-unavailable");
  const canvas = await imageToCanvas(file);
  const input = window.tf.tidy(() => window.tf.browser.fromPixels(canvas, 3).toFloat().div(127).sub(1).expandDims(0));
  let outputs;
  try {
    const started = performance.now();
    outputs = window.tf.tidy(() => model.predict(input));
    const tensors = Array.isArray(outputs) ? outputs : [outputs];
    if (tensors.length !== 1) throw new Error("Model must return exactly one prediction tensor.");
    const values = await tensors[0].data();
    const elapsedMs = performance.now() - started;
    if (!values.length || values.length !== labels.length) throw new Error("Model output does not match the class labels.");
    if (Array.from(values).some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
      throw new Error("Model output contains invalid confidence scores.");
    }
    let bestIndex = 0;
    for (let index = 1; index < values.length; index += 1) {
      if (values[index] > values[bestIndex]) bestIndex = index;
    }
    return { label: labels[bestIndex], confidence: Number(values[bestIndex]), elapsedMs };
  } finally {
    if (outputs) {
      const tensors = Array.isArray(outputs) ? outputs : [outputs];
      tensors.forEach((tensor) => tensor.dispose());
    }
    input.dispose();
  }
}
