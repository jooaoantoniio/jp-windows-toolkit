/**
 * A4 — chamadas ao backend. No navegador, nada é executado.
 * A exportação só COPIA os drivers de terceiros (DISM /Export-Driver); nenhum driver é alterado.
 */
import { detectRuntime } from "../../lib/runtime";
import { OP_PROGRESS_EVENT, type OperationProgressEvent } from "../../operations/backendContract";
import type { OperationError, OperationProgress } from "../../operations/types";
import type { BackupCheck, DestinationCheck, ExportResult } from "./types";
import { parseBackupCheck, parseDestination, parseExportResult } from "./validate";

const BROWSER = "Disponível apenas no aplicativo desktop.";

export type CheckResult =
  | { status: "ok"; check: BackupCheck }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export type PickResult =
  | { status: "selected"; path: string }
  | { status: "cancelled" }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export type OpenResult = { ok: true; path: string } | { ok: false; message: string };

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function checkDriverBackup(destination: string | null): Promise<CheckResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const check = parseBackupCheck(await invoke<unknown>("check_driver_backup", { destination }));
    return check ? { status: "ok", check } : { status: "error", message: "Resposta inválida do backend para a verificação do backup." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}

export async function pickBackupFolder(): Promise<PickResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const raw = await invoke<unknown>("pick_backup_folder");
    if (raw === null) return { status: "cancelled" };
    return typeof raw === "string" && raw.trim()
      ? { status: "selected", path: raw }
      : { status: "error", message: "Resposta inválida do seletor de pastas." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}

const newRunId = () => `a4-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Executa a exportação. Resolve só com um resultado conferido pelo backend; qualquer falha
 * é lançada como `OperationError` (código + mensagem), nunca como sucesso.
 */
export async function exportDrivers(destination: string, onProgress: (p: Partial<OperationProgress>) => void): Promise<ExportResult> {
  if (detectRuntime() !== "tauri") throw { code: "UNAVAILABLE", message: BROWSER, recoverable: false } satisfies OperationError;
  const runId = newRunId();
  const { listen } = await import("@tauri-apps/api/event");
  const unlisten = await listen<OperationProgressEvent>(OP_PROGRESS_EVENT, (e) => {
    const p = e.payload;
    if (p?.runId !== runId) return;
    onProgress({
      percent: typeof p.percent === "number" ? p.percent : null,
      stage: typeof p.stage === "string" ? p.stage : null,
    });
  });
  try {
    const result = parseExportResult(await invoke<unknown>("export_drivers", { destination, runId }));
    if (!result) throw { code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o backup não foi confirmado.", recoverable: false } satisfies OperationError;
    return result;
  } finally {
    unlisten();
  }
}

export async function openBackupFolder(): Promise<OpenResult> {
  if (detectRuntime() !== "tauri") return { ok: false, message: BROWSER };
  try {
    return { ok: true, path: await invoke<string>("open_driver_backup_folder") };
  } catch (err) {
    return { ok: false, message: String(err) };
  }
}

/* ---------- Conferência de pasta de destino (usada por D6 e D8) ---------- */

export type FolderCheckResult =
  | { status: "ok"; check: DestinationCheck }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

/** Confere o texto, a existência, o tipo e o espaço livre da pasta (somente leitura). */
export async function checkDestinationFolder(destination: string): Promise<FolderCheckResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const check = parseDestination(await invoke<unknown>("check_destination_folder", { destination }));
    return check ? { status: "ok", check } : { status: "error", message: "Resposta inválida do backend para a conferência da pasta." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}
