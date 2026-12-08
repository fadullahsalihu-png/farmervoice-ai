import { getLanguage, translate } from "./i18n.js";

let player = null;
let currentAudioMap = {};
let statusElement = null;

export function configureAudio(audioMap, status) {
  currentAudioMap = audioMap;
  statusElement = status;
}

export function preloadAudio(ids) {
  for (const id of ids) {
    const audioId = currentAudioMap[id];
    if (typeof audioId !== "string") continue;
    const audio = new Audio(`audio/${getLanguage()}/${getLanguage()}-${audioId}.mp3`);
    audio.preload = "auto";
    audio.load();
  }
}

export async function playAdvice(id) {
  stopAudio();
  const audioId = currentAudioMap[id];
  if (typeof audioId !== "string") {
    if (statusElement) statusElement.textContent = translate("audioUnavailable");
    return false;
  }
  const language = getLanguage();
  const next = new Audio(`audio/${language}/${language}-${audioId}.mp3`);
  player = next;
  next.addEventListener("error", () => {
    if (player === next && statusElement) statusElement.textContent = translate("audioUnavailable");
  }, { once: true });
  try {
    await next.play();
    if (statusElement) statusElement.textContent = "";
    return true;
  } catch {
    if (statusElement) statusElement.textContent = translate("audioUnavailable");
    player = null;
    return false;
  }
}

export function stopAudio() {
  if (player) {
    player.pause();
    player.currentTime = 0;
    player = null;
  }
}
