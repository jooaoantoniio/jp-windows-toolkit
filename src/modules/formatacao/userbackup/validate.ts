/**
 * A5 — validação das respostas do backend. Os objetos são reconstruídos só com os campos conhecidos;
 * formato inesperado é tratado como erro (nada é exibido parcialmente).
 */
import { parseDestination } from "../../../core/services/drivers/validate";
import type { BackupResult, FolderResult, FolderScan, UserBackupCheck, UserFolderId } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

export const FOLDER_IDS: readonly UserFolderId[] = ["desktop", "documents", "downloads", "pictures", "videos"];
const isFolderId = (v: unknown): v is UserFolderId => FOLDER_IDS.includes(v as UserFolderId);

function parseScan(v: unknown): FolderScan | null {
  if (!isObj(v) || !isFolderId(v.id) || !text(v.label) || typeof v.exists !== "boolean") return null;
  if (v.path !== null && !text(v.path)) return null;
  if (![v.files, v.bytes, v.links, v.unreadable].every(nonNegInt)) return null;
  const r = v as unknown as FolderScan;
  // Pasta inexistente não tem conteúdo.
  if (!r.exists && (r.files > 0 || r.bytes > 0)) return null;
  return { id: r.id, label: r.label, path: r.path, exists: r.exists, files: r.files, bytes: r.bytes, links: r.links, unreadable: r.unreadable };
}

export function parseFolderScans(v: unknown): FolderScan[] | null {
  if (!Array.isArray(v)) return null;
  const list = v.map(parseScan);
  if (list.some((s) => s === null)) return null;
  const scans = list as FolderScan[];
  return new Set(scans.map((s) => s.id)).size === scans.length ? scans : null;
}

export function parseUserBackupCheck(v: unknown): UserBackupCheck | null {
  if (!isObj(v) || typeof v.running !== "boolean") return null;
  const destination = v.destination === null ? null : parseDestination(v.destination);
  if (v.destination !== null && !destination) return null;
  return { destination, running: v.running };
}

function parseFolderResult(v: unknown): FolderResult | null {
  if (!isObj(v) || !text(v.id) || !text(v.label) || !nonNegInt(v.files) || !nonNegInt(v.bytes)) return null;
  return { id: v.id, label: v.label, files: v.files, bytes: v.bytes };
}

export function parseBackupResult(v: unknown): BackupResult | null {
  if (!isObj(v) || !text(v.folder) || !Array.isArray(v.folders) || !Array.isArray(v.failures) || !Array.isArray(v.missing)) return null;
  if (![v.files, v.bytes, v.failed, v.skippedLinks, v.durationMs].every(nonNegInt)) return null;
  if (!v.failures.every((f) => typeof f === "string") || !v.missing.every((m) => typeof m === "string")) return null;
  const folders = v.folders.map(parseFolderResult);
  if (folders.length === 0 || folders.some((f) => f === null)) return null;
  const list = folders as FolderResult[];
  const r = v as unknown as BackupResult;
  // Coerência: os totais são a soma das pastas, algo foi copiado e as falhas listadas não excedem as contadas.
  if (list.reduce((n, f) => n + f.files, 0) !== r.files || list.reduce((n, f) => n + f.bytes, 0) !== r.bytes) return null;
  if (r.files === 0 || r.failures.length > r.failed) return null;
  return {
    folder: r.folder,
    folders: list,
    files: r.files,
    bytes: r.bytes,
    failed: r.failed,
    failures: [...r.failures],
    skippedLinks: r.skippedLinks,
    missing: [...r.missing],
    durationMs: r.durationMs,
  };
}
