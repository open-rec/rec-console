import english from "./en.json";

const storageKey = "openrec.language";
function detect(): "en" | "zh-CN" {
  if (typeof window === "undefined") return "zh-CN";
  try {
    const saved = window.history.state?.language ?? localStorage.getItem(storageKey);
    if (saved === "en" || saved === "zh-CN") return saved;
  } catch { /* Use browser settings when storage is unavailable. */ }
  return /^zh\b/i.test(navigator.language) ? "zh-CN" : "en";
}

export const locale = detect();
export function t(key: keyof typeof english, ...values: unknown[]): string {
  const message = locale === "en" ? english[key] : key;
  return message.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]));
}

export function changeLanguage(languagePage: string) {
  const language = locale === "en" ? "zh-CN" : "en";
  window.history.replaceState({ languagePage, language }, "");
  try {
    localStorage.setItem(storageKey, language);
  } catch { /* History keeps the selection for this tab. */ }
  window.location.reload();
}

// The API also serves older clients. Translate only known server-owned messages.
export function message(value: string): string {
  if (locale !== "en") return value;
  if (Object.hasOwn(english, value)) return t(value as keyof typeof english);
  const metric = /^(\w+) 增幅超过 0\.5 个百分点$/.exec(value);
  return metric ? english["{metric} 增幅超过 0.5 个百分点"].replace("{metric}", metric[1]) : value;
}
