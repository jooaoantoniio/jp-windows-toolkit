/** A3 — chamadas ao backend (leitura do BCD e remoção de uma entrada). No navegador, nada é lido nem removido. */
import { detectRuntime } from "../lib/runtime";
import type { BcdReport } from "./types";
import { parseBcdReport } from "./validate";

export type BcdResult =
  | { status: "ok"; report: BcdReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export async function readBootEntries(): Promise<BcdResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const report = parseBcdReport(await invoke<unknown>("read_boot_entries"));
    return report ? { status: "ok", report } : { status: "error", message: "Resposta inválida do backend para as entradas de inicialização." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}

/* ---------- Remoção de uma entrada (com cópia de segurança do BCD) ---------- */

export interface RemoveResult {
  removedId: string;
  description: string;
  /** Cópia de segurança do BCD feita antes da remoção. */
  backupPath: string;
  remainingEntries: number;
  /** Aviso da conferência final, quando algo inesperado foi encontrado. */
  warning: string | null;
}

export type RemoveOutcome =
  | { status: "ok"; result: RemoveResult }
  /** `code`: PROTECTED, ELEVATION_REQUIRED, BACKUP_FAILED, DELETE_FAILED, NOT_FOUND, BUSY… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const GUID = /^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/;

/** Reconstrói só os campos conhecidos; formato incoerente descarta a resposta (a remoção não é dada como feita). */
export function parseRemoveResult(v: unknown): RemoveResult | null {
  if (!isObj(v) || typeof v.removedId !== "string" || !GUID.test(v.removedId)) return null;
  if (typeof v.description !== "string" || v.description.trim() === "") return null;
  if (typeof v.backupPath !== "string" || v.backupPath.trim() === "") return null;
  if (typeof v.remainingEntries !== "number" || !Number.isSafeInteger(v.remainingEntries) || v.remainingEntries < 0) return null;
  if (!(v.warning === null || typeof v.warning === "string")) return null;
  return { removedId: v.removedId, description: v.description, backupPath: v.backupPath, remainingEntries: v.remainingEntries, warning: v.warning };
}

const errorOf = (err: unknown): { code: string; message: string } =>
  isObj(err) && typeof err.code === "string" && typeof err.message === "string" ? { code: err.code, message: err.message } : { code: "UNEXPECTED", message: String(err) };

/** Remove UMA entrada do BCD. A interface envia só o identificador; o backend refaz todas as proteções. */
export async function removeBootEntry(id: string): Promise<RemoveOutcome> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const result = parseRemoveResult(await invoke<unknown>("remove_boot_entry", { id }));
    return result ? { status: "ok", result } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: a remoção não foi confirmada. Recarregue a lista e confira." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}
