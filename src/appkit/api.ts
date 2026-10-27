/** D4, D5 e D7 — chamadas ao backend (localizar e abrir CPU-Z, HWMonitor e EasyBCD). No navegador, nada é executado. */
import { detectRuntime } from "../lib/runtime";

export type AppLocation = "program-files" | "app-downloads" | "downloads";

export interface AppCheck {
  found: boolean;
  path: string | null;
  version: string | null;
  location: AppLocation | null;
  /** Assinatura digital válida do fabricante. */
  trusted: boolean;
  reason: string | null;
}

export type AppResult =
  | { status: "ok"; check: AppCheck }
  /** `code`: NOT_FOUND, UNTRUSTED, LAUNCH_FAILED, INVALID_REQUEST… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

const LOCATIONS: readonly AppLocation[] = ["program-files", "app-downloads", "downloads"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";

/** Reconstrói só os campos conhecidos; incoerências (confiável sem arquivo, por exemplo) descartam a resposta. */
export function parseAppCheck(v: unknown): AppCheck | null {
  if (!isObj(v) || typeof v.found !== "boolean" || typeof v.trusted !== "boolean") return null;
  if (!strOrNull(v.path) || !strOrNull(v.version) || !strOrNull(v.reason)) return null;
  const location = v.location === null ? null : (LOCATIONS.find((l) => l === v.location) ?? undefined);
  if (location === undefined) return null;
  if (v.found && (v.path === null || v.path.trim() === "" || location === null)) return null;
  if (!v.found && (v.trusted || v.path !== null)) return null;
  return { found: v.found, path: v.path, version: v.version, location, trusted: v.trusted, reason: v.reason };
}

const errorOf = (err: unknown): { code: string; message: string } =>
  isObj(err) && typeof err.code === "string" && typeof err.message === "string" ? { code: err.code, message: err.message } : { code: "UNEXPECTED", message: String(err) };

async function call(command: "check_app" | "launch_app", id: string): Promise<AppResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const check = parseAppCheck(await invoke<unknown>(command, { id }));
    return check ? { status: "ok", check } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o resultado foi descartado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}

export const checkApp = (id: string) => call("check_app", id);
export const launchApp = (id: string) => call("launch_app", id);
