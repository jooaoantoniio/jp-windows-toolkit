/** D1 — chamadas ao backend (instalação pelo winget). No navegador, nada é executado. */
import { PACK_INSTALLER_SIGNERS, WINGET_PACKAGES } from "../data/packApps";
import { detectRuntime } from "../../../core/lib/runtime";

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

/* ---------- Instalador oficial alternativo (só CCleaner) ---------- */

export interface PackDownload {
  path: string;
  bytes: number;
  /** SHA-256 em maiúsculas (64 caracteres hexadecimais). */
  sha256: string;
  signer: string;
}

export type PackDownloadResult =
  | { status: "ok"; download: PackDownload }
  /** `code`: VERIFICATION_FAILED, DOWNLOAD_FAILED, TIMEOUT, WRITE_FAILED, BUSY… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

export type PackRunResult = { status: "ok"; path: string } | { status: "error"; code: string; message: string } | { status: "unavailable"; message: string };

/** Reconstrói só os campos conhecidos; assinante fora da lista do programa ou formato incoerente descarta a resposta. */
export function parsePackDownload(v: unknown, appId: string): PackDownload | null {
  const signers = PACK_INSTALLER_SIGNERS[appId];
  if (!signers || !isObj(v) || typeof v.path !== "string" || v.path.trim() === "") return null;
  if (typeof v.bytes !== "number" || !Number.isSafeInteger(v.bytes) || v.bytes <= 0) return null;
  if (typeof v.sha256 !== "string" || !/^[0-9A-F]{64}$/.test(v.sha256)) return null;
  if (typeof v.signer !== "string" || !signers.includes(v.signer)) return null;
  return { path: v.path, bytes: v.bytes, sha256: v.sha256, signer: v.signer };
}

export async function downloadPackInstaller(id: string): Promise<PackDownloadResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const download = parsePackDownload(await invoke<unknown>("download_pack_installer", { id }), id);
    return download ? { status: "ok", download } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o resultado do download foi descartado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}

export async function runPackInstaller(id: string): Promise<PackRunResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const r = await invoke<unknown>("run_pack_installer", { id });
    return isObj(r) && r.started === true && typeof r.path === "string"
      ? { status: "ok", path: r.path }
      : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o resultado foi descartado." };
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
