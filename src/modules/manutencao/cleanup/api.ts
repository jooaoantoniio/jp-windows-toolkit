/** C1 — chamada ao backend (análise da limpeza, somente leitura). No navegador, nada é lido. */
import { detectRuntime } from "../../../core/lib/runtime";

export type CategoryStatus = "ok" | "missing" | "denied" | "partial";

export interface CategorySize {
  id: string;
  status: CategoryStatus;
  bytes: number;
  files: number;
  unreadable: number;
}

export interface CleanupAnalysis {
  readAtMs: number;
  categories: CategorySize[];
}

export type CleanupAnalysisResult =
  | { status: "ok"; analysis: CleanupAnalysis }
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

const STATUSES: readonly CategoryStatus[] = ["ok", "missing", "denied", "partial"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Reconstrói só os campos conhecidos; formato incoerente descarta a leitura inteira. */
export function parseCleanupAnalysis(v: unknown, knownIds: readonly string[]): CleanupAnalysis | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !Array.isArray(v.categories)) return null;
  const categories: CategorySize[] = [];
  for (const c of v.categories) {
    if (!isObj(c) || typeof c.id !== "string" || !knownIds.includes(c.id)) return null;
    const status = STATUSES.find((s) => s === c.status);
    if (!status || !nonNegInt(c.bytes) || !nonNegInt(c.files) || !nonNegInt(c.unreadable)) return null;
    categories.push({ id: c.id, status, bytes: c.bytes, files: c.files, unreadable: c.unreadable });
  }
  if (new Set(categories.map((c) => c.id)).size !== categories.length) return null;
  return { readAtMs: v.readAtMs, categories };
}

export async function analyzeCleanup(knownIds: readonly string[]): Promise<CleanupAnalysisResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const analysis = parseCleanupAnalysis(await invoke<unknown>("analyze_cleanup"), knownIds);
    return analysis
      ? { status: "ok", analysis }
      : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: a análise foi descartada." };
  } catch (err) {
    if (isObj(err) && typeof err.code === "string" && typeof err.message === "string") return { status: "error", code: err.code, message: err.message };
    return { status: "error", code: "UNEXPECTED", message: String(err) };
  }
}

/* ---------- Limpeza (remoção) ---------- */

export type CleanStatus = "ok" | "missing" | "admin-required" | "service-error" | "cancelled";

export type FailReason = "in-use" | "denied" | "other";

export interface FailedFile {
  /** Caminho relativo à pasta da categoria. */
  path: string;
  reason: FailReason;
}

export interface CategoryResult {
  id: string;
  status: CleanStatus;
  freedBytes: number;
  removedFiles: number;
  failedFiles: number;
  failedSamples: FailedFile[];
}

const FAIL_REASONS: readonly FailReason[] = ["in-use", "denied", "other"];

export interface CleanupResult {
  finishedAtMs: number;
  cancelled: boolean;
  categories: CategoryResult[];
}

const CLEAN_STATUSES: readonly CleanStatus[] = ["ok", "missing", "admin-required", "service-error", "cancelled"];

export function parseCleanupResult(v: unknown, knownIds: readonly string[]): CleanupResult | null {
  if (!isObj(v) || !nonNegInt(v.finishedAtMs) || typeof v.cancelled !== "boolean" || !Array.isArray(v.categories)) return null;
  const categories: CategoryResult[] = [];
  for (const c of v.categories) {
    if (!isObj(c) || typeof c.id !== "string" || !knownIds.includes(c.id)) return null;
    const status = CLEAN_STATUSES.find((s) => s === c.status);
    if (!status || !nonNegInt(c.freedBytes) || !nonNegInt(c.removedFiles) || !nonNegInt(c.failedFiles)) return null;
    if (!Array.isArray(c.failedSamples) || c.failedSamples.length > c.failedFiles) return null;
    const failedSamples: FailedFile[] = [];
    for (const f of c.failedSamples) {
      const reason = isObj(f) ? FAIL_REASONS.find((x) => x === f.reason) : undefined;
      if (!isObj(f) || typeof f.path !== "string" || !reason) return null;
      failedSamples.push({ path: f.path, reason });
    }
    categories.push({ id: c.id, status, freedBytes: c.freedBytes, removedFiles: c.removedFiles, failedFiles: c.failedFiles, failedSamples });
  }
  if (new Set(categories.map((c) => c.id)).size !== categories.length) return null;
  return { finishedAtMs: v.finishedAtMs, cancelled: v.cancelled, categories };
}

/* ---------- Otimização das unidades ---------- */

export type MediaKind = "ssd" | "hdd" | "unknown";
export type OptimizeAction = "trim" | "defrag" | "none";

export interface DriveOptimization {
  drive: string;
  media: MediaKind;
  fileSystem: string | null;
  action: OptimizeAction;
  done: boolean | null;
  error: string | null;
}

const MEDIA: readonly MediaKind[] = ["ssd", "hdd", "unknown"];
const ACTIONS: readonly OptimizeAction[] = ["trim", "defrag", "none"];

/** Ação incoerente com o tipo (defrag em SSD, TRIM sem SSD) descarta a leitura inteira. */
export function parseOptimization(v: unknown): DriveOptimization[] | null {
  if (!Array.isArray(v)) return null;
  const rows: DriveOptimization[] = [];
  for (const r of v) {
    if (!isObj(r) || typeof r.drive !== "string" || !/^[A-Z]:$/.test(r.drive)) return null;
    const media = MEDIA.find((m) => m === r.media);
    const action = ACTIONS.find((a) => a === r.action);
    if (!media || !action) return null;
    if ((action === "trim" && media !== "ssd") || (action === "defrag" && media !== "hdd")) return null;
    if (!(r.fileSystem === null || typeof r.fileSystem === "string")) return null;
    if (!(r.done === null || typeof r.done === "boolean")) return null;
    if (!(r.error === null || typeof r.error === "string")) return null;
    rows.push({ drive: r.drive, media, fileSystem: r.fileSystem, action, done: r.done, error: r.error });
  }
  if (new Set(rows.map((r) => r.drive)).size !== rows.length) return null;
  return rows;
}

/* ---------- Chamadas ---------- */

export type ApiResult<T> =
  | { status: "ok"; value: T }
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

async function call<T>(command: string, args: Record<string, unknown> | undefined, parse: (v: unknown) => T | null, what: string): Promise<ApiResult<T>> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const value = parse(await invoke<unknown>(command, args));
    return value !== null ? { status: "ok", value } : { status: "error", code: "INVALID_RESPONSE", message: `Resposta inválida do backend: ${what} foi descartado.` };
  } catch (err) {
    if (isObj(err) && typeof err.code === "string" && typeof err.message === "string") return { status: "error", code: err.code, message: err.message };
    return { status: "error", code: "UNEXPECTED", message: String(err) };
  }
}

export const runCleanup = (ids: string[], knownIds: readonly string[]) => call("run_cleanup", { ids }, (v) => parseCleanupResult(v, knownIds), "o resultado da limpeza");
export const listOptimization = () => call("list_optimization", undefined, parseOptimization, "o resultado da leitura das unidades");
export const runOptimization = (drives: string[]) => call("run_optimization", { drives }, parseOptimization, "o resultado da otimização");

/** Executa o script de limpeza (limpeza.bat) em uma janela de console e espera o fim. */
export async function runCleanupScript(): Promise<ApiResult<null>> {
  return call("run_cleanup_script", undefined, () => null as null, "o resultado do script");
}

export async function cancelCleanup(): Promise<void> {
  if (detectRuntime() !== "tauri") return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("cancel_cleanup");
  } catch {
    /* sem efeito: a limpeza termina normalmente */
  }
}
