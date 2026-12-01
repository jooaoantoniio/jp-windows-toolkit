/** D2 (Pendrive Bootável) — chamadas ao backend (localizar e abrir o Rufus). No navegador, nada é executado. */
import { detectRuntime } from "../../../core/lib/runtime";

export type RufusLocation = "winget" | "app-downloads" | "downloads";

export interface RufusCheck {
  found: boolean;
  path: string | null;
  version: string | null;
  location: RufusLocation | null;
  /** Assinatura digital válida do autor do Rufus (Akeo Consulting). */
  trusted: boolean;
  reason: string | null;
}

export type RufusResult =
  | { status: "ok"; check: RufusCheck }
  /** `code`: NOT_FOUND, UNTRUSTED, LAUNCH_FAILED… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

const LOCATIONS: readonly RufusLocation[] = ["winget", "app-downloads", "downloads"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";

/** Reconstrói só os campos conhecidos; incoerências (confiável sem arquivo, por exemplo) descartam a resposta. */
export function parseRufusCheck(v: unknown): RufusCheck | null {
  if (!isObj(v) || typeof v.found !== "boolean" || typeof v.trusted !== "boolean") return null;
  if (!strOrNull(v.path) || !strOrNull(v.version) || !strOrNull(v.reason)) return null;
  const location = v.location === null ? null : (LOCATIONS.find((l) => l === v.location) ?? undefined);
  if (location === undefined) return null;
  if (v.found && (v.path === null || v.path.trim() === "" || location === null)) return null;
  if (!v.found && (v.trusted || v.path !== null)) return null;
  if (v.trusted && !v.found) return null;
  return { found: v.found, path: v.path, version: v.version, location, trusted: v.trusted, reason: v.reason };
}

const errorOf = (err: unknown): { code: string; message: string } =>
  isObj(err) && typeof err.code === "string" && typeof err.message === "string" ? { code: err.code, message: err.message } : { code: "UNEXPECTED", message: String(err) };

async function call(command: "check_rufus" | "launch_rufus"): Promise<RufusResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const check = parseRufusCheck(await invoke<unknown>(command));
    return check ? { status: "ok", check } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o resultado foi descartado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}

export const checkRufus = () => call("check_rufus");
export const launchRufus = () => call("launch_rufus");
