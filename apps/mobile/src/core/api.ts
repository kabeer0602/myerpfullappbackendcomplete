import { Platform } from "react-native";
import { create } from "zustand";

import { readLanguage, readRefresh, removeRefresh, writeLanguage, writeRefresh } from "./account-storage";

type Tokens = { access_token: string; refresh_token: string };
export type Language = "en" | "hi";

const base = process.env.EXPO_PUBLIC_API_URL ??
  (Platform.OS === "android" ? "http://10.0.2.2:8000" : Platform.OS === "web" ? "" : "http://localhost:8000");
const sameOriginWeb = Platform.OS === "web" && base === "";
const localAndroid = Platform.OS === "android" && process.env.EXPO_PUBLIC_LOCAL_ANDROID === "1" &&
  ["http://10.0.2.2:8000", "http://127.0.0.1:8000"].includes(base.replace(/\/$/, ""));

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const useAccount = create<{
  access: string | null;
  language: Language;
  ready: boolean;
}>()(() => ({ access: null, language: "en", ready: false }));

async function rawWithPrefix<T>(prefix: string, path: string, options?: RequestInit): Promise<T> {
  if (!__DEV__ && !sameOriginWeb && !localAndroid && !base.startsWith("https://")) {
    throw new Error("Configure a secure API URL for this build.");
  }
  const response = await fetch(base.replace(/\/$/, "") + prefix + path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = result?.detail;
    const message = typeof detail === "string" ? detail :
      Array.isArray(detail) ? detail.map(item => `${item.loc?.slice(1).join(".")}: ${item.msg}`).join("\n") :
      detail?.message ? `${detail.message}: ${detail.fields?.join(", ") ?? ""}` : "The request could not be completed.";
    throw new ApiError(response.status, message);
  }
  return result as T;
}

function raw<T>(path: string, options?: RequestInit): Promise<T> {
  return rawWithPrefix<T>("/api/v1", path, options);
}

let sessionGeneration = 0;
let rotating: Promise<void> | null = null;
let storageWrites = Promise.resolve();

function changeSessionStorage(write: () => Promise<void>) {
  storageWrites = storageWrites.then(write, write);
  return storageWrites;
}

function storeSession(tokens: Tokens, generation: number) {
  return changeSessionStorage(async () => {
    if (generation !== sessionGeneration) return;
    await writeRefresh(tokens.refresh_token);
    if (generation === sessionGeneration) useAccount.setState({ access: tokens.access_token });
  });
}

export async function signIn(tokens: Tokens) {
  await storeSession(tokens, ++sessionGeneration);
}

export async function saveLanguage(language: Language) {
  await writeLanguage(language);
  useAccount.setState({ language });
}

export async function clearAccount() {
  sessionGeneration += 1;
  useAccount.setState({ access: null });
  await changeSessionStorage(removeRefresh);
}

/** Revoke the current device session on the server and always clear local credentials. */
export async function signOut() {
  try {
    await api("/auth/sessions/current", { method: "DELETE" });
  } catch {
    // Clear local tokens even if the server session already expired or device is offline.
  } finally {
    await clearAccount();
  }
}

async function refresh() {
  if (!rotating) {
    const generation = sessionGeneration;
    rotating = (async () => {
      const token = await readRefresh();
      if (!token) return;
      try {
        const result = await raw<Tokens>("/auth/refresh", {
          method: "POST", body: JSON.stringify({ refresh_token: token }),
        });
        await storeSession(result, generation);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401 && generation === sessionGeneration) {
          await clearAccount();
          return;
        }
        throw error;
      }
    })().finally(() => { rotating = null; });
  }
  await rotating;
}

export async function hydrate() {
  const language = await readLanguage();
  if (language === "hi") useAccount.setState({ language });
  try {
    await refresh();
  } finally {
    useAccount.setState({ ready: true });
  }
}

export function publicPost<T>(path: string, body: object) {
  return raw<T>(path, { method: "POST", body: JSON.stringify(body) });
}

async function authorizedRequest<T>(
  prefix: string,
  path: string,
  options: { method?: string; data?: object; signal?: AbortSignal; idempotency?: string } = {},
) {
  const call = (access: string | null) => rawWithPrefix<T>(prefix, path, {
    method: options.method ?? "GET",
    body: options.data === undefined ? undefined : JSON.stringify(options.data),
    signal: options.signal,
    headers: {
      ...(access ? { Authorization: "Bearer " + access } : {}),
      ...(options.idempotency ? { "Idempotency-Key": options.idempotency } : {}),
    },
  });
  const previous = useAccount.getState().access;
  try {
    return await call(previous);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    if (previous === useAccount.getState().access) await refresh();
    const access = useAccount.getState().access;
    if (!access) throw error;
    return call(access);
  }
}

export function api<T>(path: string, options: {
  method?: string; data?: object; signal?: AbortSignal; idempotency?: string;
} = {}) {
  return authorizedRequest<T>("/api/v1", path, options);
}

export function apiRoot<T>(path: string, options: {
  method?: string; data?: object; signal?: AbortSignal; idempotency?: string;
} = {}) {
  return authorizedRequest<T>("", path, options);
}

export type { Tokens };
