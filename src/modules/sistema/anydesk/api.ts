/** B10 — chamadas ao backend (download do instalador oficial do AnyDesk). No navegador, nada é executado. */
import { ANYDESK_SIGNER } from "../data/anydesk";
import { detectRuntime } from "../../../core/lib/runtime";

export interface AnydeskDownload {
  path: string;
  bytes: number;
  /** SHA-256 em maiúsculas (64 caracteres hexadecimais). */
  sha256: string;
  signer: string;
}

export type DownloadResult =
  | { status: "ok"; download: AnydeskDownload }
  /** `code`: VERIFICATION_FAILED, DOWNLOAD_FAILED, TIMEOUT, WRITE_FAILED, BUSY… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

export type FolderResult = { status: "ok"; path: string } | { status: "error"; message: string } | { status: "unavailable"; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reconstrói só os campos conhecidos; assinante diferente do esperado ou formato incoerente descarta a resposta. */
export function parseDownload(v: unknown): AnydeskDownload | null {
  if (!isObj(v) || typeof v.path !== "string" || v.path.trim() === "") return null;
  if (typeof v.bytes !== "number" || !Number.isSafeInteger(v.bytes) || v.bytes <= 0) return null;
  if (typeof v.sha256 !== "string" || !/^[0-9A-F]{64}$/.test(v.sha256)) return null;
  if (v.signer !== ANYDESK_SIGNER) return null;
  return { path: v.path, bytes: v.bytes, sha256: v.sha256, signer: v.signer };
}

const errorOf = (err: unknown): { code: string; message: string } =>
  isObj(err) && typeof err.code === "string" && typeof err.message === "string" ? { code: err.code, message: err.message } : { code: "UNEXPECTED", message: String(err) };

export async function downloadAnydesk(): Promise<DownloadResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const download = parseDownload(await invoke<unknown>("download_anydesk"));
    return download ? { status: "ok", download } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o resultado do download foi descartado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}

export async function openAnydeskFolder(): Promise<FolderResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await invoke<unknown>("open_anydesk_folder");
    return typeof path === "string" ? { status: "ok", path } : { status: "error", message: "Resposta inválida do backend." };
  } catch (err) {
    return { status: "error", message: errorOf(err).message };
  }
}
