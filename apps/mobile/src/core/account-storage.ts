import * as SecureStore from "expo-secure-store";

const refreshKey = "smart-erp.refresh.v1";
const languageKey = "smart-erp.language.v1";
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const readRefresh = () => SecureStore.getItemAsync(refreshKey);
export const writeRefresh = (token: string) => SecureStore.setItemAsync(refreshKey, token, options);
export const removeRefresh = () => SecureStore.deleteItemAsync(refreshKey);
export const readLanguage = () => SecureStore.getItemAsync(languageKey);
export const writeLanguage = (language: string) => SecureStore.setItemAsync(languageKey, language, options);
