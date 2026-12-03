let refreshToken: string | null = null;
let preferredLanguage: string | null = null;
const languageKey = "smart-erp.language.v1";

export async function readRefresh() { return refreshToken; }
export async function writeRefresh(token: string) { refreshToken = token; }
export async function removeRefresh() { refreshToken = null; }

export async function readLanguage() {
  try {
    return globalThis.localStorage.getItem(languageKey) ?? preferredLanguage;
  } catch {
    return preferredLanguage;
  }
}

export async function writeLanguage(language: string) {
  preferredLanguage = language;
  try {
    globalThis.localStorage.setItem(languageKey, language);
  } catch {
    // The current tab still retains the language preference.
  }
}
