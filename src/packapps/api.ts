/** D1 — chamadas ao backend (instalação pelo winget). No navegador, nada é executado. */
import { WINGET_PACKAGES } from "../data/packApps";
import { detectRuntime } from "../lib/runtime";

export type InstallStatus = "installed" | "already-installed" | "failed" | "cancelled" | "skipped";

export interface AppResult {
  id: string;
  status: InstallStatus;
  exitCode: number | null;
  message: string;
}

export interface PackResult {
  finishedAtMs: number;
  cancelled: boolean;
  apps: AppResult[];
}

export type InstallResult =
  | { status: "ok"; result: PackResult }
  /** `code`: ELEVATION_REQUIRED, WINGET_MISSING, BUSY, INVALID_REQUEST… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

const STATUSES: readonly InstallStatus[] = ["installed", "already-installed", "failed", "cancelled", "skipped"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reconstrói só os campos conhecidos; programa fora da lista fixa ou formato incoerente descarta a resposta. */
export function parsePackResult(v: unknown): PackResult | null {
  if (!isObj(v) || !Number.isSafeInteger(v.finishedAtMs) || (v.finishedAtMs as number) < 0 || typeof v.cancelled !== "boolean" || !Array.isArray(v.apps)) return null;
  const apps: AppResult[] = [];
  for (const a of v.apps) {
    if (!isObj(a) || typeof a.id !== "string" || !WINGET_PACKAGES.some((p) => p.appId === a.id)) return null;
    const status = STATUSES.find((s) => s === a.status);
    if (!status || typeof a.message !== "string") return null;
    if (!(a.exitCode === null || (typeof a.exitCode === "number" && Number.isSafeInteger(a.exitCode)))) return null;
    apps.push({ id: a.id, status, exitCode: a.exitCode, message: a.message.slice(0, 300) });
  }
  if (new Set(apps.map((a) => a.id)).size !== apps.length) return null;
  return { finishedAtMs: v.finishedAtMs as number, cancelled: v.cancelled, apps };
}

const errorOf = (err: unknown): { code: string; message: string } =>
  isObj(err) && typeof err.code === "string" && typeof err.message === "string" ? { code: err.code, message: err.message } : { code: "UNEXPECTED", message: String(err) };

export async function installPack(ids: string[]): Promise<InstallResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const result = parsePackResult(await invoke<unknown>("install_pack", { ids }));
    return result ? { status: "ok", result } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o resultado da instalação foi descartado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}

export async function cancelPackInstall(): Promise<void> {
  if (detectRuntime() !== "tauri") return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("cancel_pack_install");
  } catch {
    /* sem efeito: a instalação termina normalmente */
  }
}
