/**
 * A4 — validação das respostas do backend. Os objetos são reconstruídos só com os campos conhecidos;
 * formato inesperado é tratado como erro (nada é exibido parcialmente).
 */
import type { BackupCheck, DestinationCheck, DriverEstimate, ExportResult } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const optNum = (v: unknown): v is number | null => v === null || nonNegInt(v);
const optStr = (v: unknown): v is string | null => v === null || typeof v === "string";
const optBool = (v: unknown): v is boolean | null => v === null || typeof v === "boolean";
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

export function parseDestination(v: unknown): DestinationCheck | null {
  if (!isObj(v) || (v.status !== "ok" && v.status !== "invalid")) return null;
  if (!optStr(v.detail) || !optNum(v.freeBytes) || !optNum(v.totalBytes) || typeof v.onSystemDrive !== "boolean") return null;
  // "invalid" sempre explica o motivo.
  if (v.status === "invalid" && !text(v.detail)) return null;
  return { status: v.status, detail: v.detail, freeBytes: v.freeBytes, totalBytes: v.totalBytes, onSystemDrive: v.onSystemDrive };
}

function parseEstimate(v: unknown): DriverEstimate | null {
  if (!isObj(v) || !nonNegInt(v.packages) || !nonNegInt(v.bytes) || !nonNegInt(v.requiredBytes)) return null;
  if (v.requiredBytes < v.bytes) return null;
  return { packages: v.packages, bytes: v.bytes, requiredBytes: v.requiredBytes };
}

export function parseBackupCheck(v: unknown): BackupCheck | null {
  if (!isObj(v) || !optBool(v.elevated) || !optBool(v.enoughSpace) || typeof v.running !== "boolean") return null;
  const destination = v.destination === null ? null : parseDestination(v.destination);
  const estimate = v.estimate === null ? null : parseEstimate(v.estimate);
  if ((v.destination !== null && !destination) || (v.estimate !== null && !estimate)) return null;
  return { elevated: v.elevated, destination, estimate, enoughSpace: v.enoughSpace, running: v.running };
}

export function parseExportResult(v: unknown): ExportResult | null {
  if (!isObj(v) || !text(v.folder) || !text(v.logPath)) return null;
  if (![v.packages, v.infFiles, v.bytes, v.durationMs].every(nonNegInt) || !optNum(v.dismTotal)) return null;
  const r = v as unknown as ExportResult;
  // Coerência: cada pacote tem ao menos um .inf, e o DISM nunca informa mais pacotes do que os encontrados.
  if (r.infFiles < r.packages || (r.dismTotal !== null && r.packages < r.dismTotal)) return null;
  return {
    folder: r.folder,
    packages: r.packages,
    infFiles: r.infFiles,
    bytes: r.bytes,
    dismTotal: r.dismTotal,
    logPath: r.logPath,
    durationMs: r.durationMs,
  };
}
