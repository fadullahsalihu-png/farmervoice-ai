let strings = {};
let currentLanguage = "en";
const TODO = "TODO-HA-REVIEW";

export async function loadTranslations() {
  const response = await fetch("i18n.json");
  if (!response.ok) throw new Error(`Could not load translations (${response.status}).`);
  strings = await response.json();
}

export function setLanguage(language) {
  currentLanguage = language === "ha" ? "ha" : "en";
  return currentLanguage;
}

export function getLanguage() {
  return currentLanguage;
}

export function translate(key) {
  const value = strings[currentLanguage] && strings[currentLanguage][key];
  if (typeof value !== "string" || value === TODO || value.trim() === "") {
    if (new URLSearchParams(location.search).has("dev") && currentLanguage === "ha") {
      return strings.en[key] || key;
    }
    return strings.en[key] || key;
  }
  return value;
}

export function applyTranslations(root = document) {
  for (const element of root.querySelectorAll("[data-i18n]")) {
    const key = element.dataset.i18n;
    const translated = strings[currentLanguage] && strings[currentLanguage][key];
    if (currentLanguage === "ha" && translated === TODO && new URLSearchParams(location.search).has("dev")) {
      element.textContent = `${strings.en[key] || key} · ${translate("developmentTodo")}`;
    } else {
      element.textContent = translate(key);
    }
  }
  document.documentElement.lang = currentLanguage;
}
