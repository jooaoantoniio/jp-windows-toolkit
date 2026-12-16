/**
 * A1 — chamadas ao backend. No navegador, nada é executado.
 * O backup só COPIA as pastas do usuário e os favoritos dos navegadores; os originais nunca são alterados ou apagados.
 */
import { detectRuntime } from "../../../core/lib/runtime";
import { OP_PROGRESS_EVENT, type OperationProgressEvent } from "../../../core/operations/backendContract";
import type { OperationError, OperationProgress } from "../../../core/operations/types";
import type { BackupResult, BrowserId, BrowserScan, FolderScan, UserBackupCheck, UserFolderId } from "./types";
import { parseBackupResult, parseBrowserScans, parseFolderScans, parseUserBackupCheck } from "./validate";

const BROWSER = "Disponível apenas no aplicativo desktop.";

export type ScanResult =
  | { status: "ok"; folders: FolderScan[] }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export type BrowserScanResult =
  | { status: "ok"; browsers: BrowserScan[] }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export type CheckResult =
  | { status: "ok"; check: UserBackupCheck }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export type OpenResult = { ok: true; path: string } | { ok: false; message: string };

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function scanUserFolders(): Promise<ScanResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const folders = parseFolderScans(await invoke<unknown>("scan_user_folders"));
    return folders ? { status: "ok", folders } : { status: "error", message: "Resposta inválida do backend para a leitura das pastas." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}

/** Navegadores, perfis e arquivos de favoritos encontrados (somente leitura). */
export async function scanBrowserBookmarks(): Promise<BrowserScanResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const browsers = parseBrowserScans(await invoke<unknown>("scan_browser_bookmarks"));
    return browsers ? { status: "ok", browsers } : { status: "error", message: "Resposta inválida do backend para a leitura dos navegadores." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}

export async function checkUserBackup(destination: string | null, folders: UserFolderId[]): Promise<CheckResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const check = parseUserBackupCheck(await invoke<unknown>("check_user_backup", { destination, folders }));
    return check ? { status: "ok", check } : { status: "error", message: "Resposta inválida do backend para a verificação do backup." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}

const newRunId = () => `a5-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Executa a cópia. Resolve só com um resultado conferido pelo backend; qualquer falha é lançada
 * como `OperationError` (código + mensagem), nunca como sucesso.
 */
export async function exportUserBackup(
  destination: string,
  folders: UserFolderId[],
  browsers: BrowserId[],
  onProgress: (p: Partial<OperationProgress>) => void,
): Promise<BackupResult> {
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
    const result = parseBackupResult(await invoke<unknown>("export_user_backup", { destination, folders, browsers, runId }));
    if (!result) throw { code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o backup não foi confirmado.", recoverable: false } satisfies OperationError;
    return result;
  } finally {
    unlisten();
  }
}

/** Pede ao backend que pare no próximo arquivo. Nada é apagado. */
export async function cancelUserBackup(): Promise<void> {
  if (detectRuntime() !== "tauri") return;
  try {
    await invoke<void>("cancel_user_backup");
  } catch {
    // O console já registra o cancelamento solicitado; o backend informa o desfecho.
  }
}

export async function openUserBackupFolder(): Promise<OpenResult> {
  if (detectRuntime() !== "tauri") return { ok: false, message: BROWSER };
  try {
    return { ok: true, path: await invoke<string>("open_user_backup_folder") };
  } catch (err) {
    return { ok: false, message: String(err) };
  }
}

/**
 * Grava o relatório do equipamento DENTRO da pasta do último backup do usuário desta sessão (o backend
 * decide o caminho; a interface só envia o texto e um nome sugerido). Falha se ainda não houve backup.
 */
export async function saveEquipmentReport(content: string, suggestedName: string): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
  if (detectRuntime() !== "tauri") return { ok: false, message: BROWSER };
  try {
    return { ok: true, path: await invoke<string>("save_equipment_report", { content, suggestedName }) };
  } catch (err) {
    return { ok: false, message: String(err) };
  }
}
