/**
 * A1 — validação das respostas do backend. Os objetos são reconstruídos só com os campos conhecidos;
 * formato inesperado é tratado como erro (nada é exibido parcialmente).
 */
import { parseDestination } from "../../../core/services/drivers/validate";
import type { BackupResult, BrowserCopyStatus, BrowserId, BrowserResult, BrowserScan, BrowserScanStatus, FolderResult, FolderScan, ProfileInfo, UserBackupCheck, UserFolderId } from "./types";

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

export const BROWSER_IDS: readonly BrowserId[] = ["chrome", "edge", "firefox", "brave", "vivaldi", "opera", "opera-gx"];
const isBrowserId = (v: unknown): v is BrowserId => BROWSER_IDS.includes(v as BrowserId);
const SCAN_STATUSES: readonly BrowserScanStatus[] = ["found", "no-bookmarks", "not-installed"];
const COPY_STATUSES: readonly BrowserCopyStatus[] = ["copied", "partial", "failed", "no-bookmarks", "not-installed"];
const sum = (list: { files: number; bytes: number }[]) => ({ files: list.reduce((n, x) => n + x.files, 0), bytes: list.reduce((n, x) => n + x.bytes, 0) });

function parseProfiles(v: unknown): ProfileInfo[] | null {
  if (!Array.isArray(v)) return null;
  const out: ProfileInfo[] = [];
  for (const p of v) {
    if (!isObj(p) || !text(p.dir) || typeof p.name !== "string" || !nonNegInt(p.files) || !nonNegInt(p.bytes) || p.files === 0) return null;
    // A pasta do perfil é um único nome (nunca um caminho).
    if (/[\\/:]|^\.\.?$/.test(p.dir)) return null;
    out.push({ dir: p.dir, name: p.name.trim() || p.dir, files: p.files, bytes: p.bytes });
  }
  return new Set(out.map((p) => p.dir.toLowerCase())).size === out.length ? out : null;
}

function parseBrowserScan(v: unknown): BrowserScan | null {
  if (!isObj(v) || !isBrowserId(v.id) || !text(v.label) || !SCAN_STATUSES.includes(v.status as BrowserScanStatus) || typeof v.installed !== "boolean") return null;
  if (v.path !== null && !text(v.path)) return null;
  if (![v.emptyProfiles, v.files, v.bytes].every(nonNegInt)) return null;
  const profiles = parseProfiles(v.profiles);
  if (!profiles) return null;
  const r = v as unknown as BrowserScan;
  const t = sum(profiles);
  // Coerência: totais = soma dos perfis; "found" se, e só se, há perfis com favoritos.
  if (t.files !== r.files || t.bytes !== r.bytes || (r.status === "found") !== (profiles.length > 0)) return null;
  return { id: r.id, label: r.label, status: r.status, installed: r.installed, path: r.path, profiles, emptyProfiles: r.emptyProfiles, files: r.files, bytes: r.bytes };
}

export function parseBrowserScans(v: unknown): BrowserScan[] | null {
  if (!Array.isArray(v)) return null;
  const list = v.map(parseBrowserScan);
  if (list.some((s) => s === null)) return null;
  const scans = list as BrowserScan[];
  return new Set(scans.map((s) => s.id)).size === scans.length ? scans : null;
}

function parseBrowserResult(v: unknown): BrowserResult | null {
  if (!isObj(v) || !isBrowserId(v.id) || !text(v.label) || !COPY_STATUSES.includes(v.status as BrowserCopyStatus)) return null;
  if (!nonNegInt(v.files) || !nonNegInt(v.bytes) || (v.detail !== null && typeof v.detail !== "string")) return null;
  const profiles = parseProfiles(v.profiles);
  if (!profiles) return null;
  const r = v as unknown as BrowserResult;
  const t = sum(profiles);
  if (t.files !== r.files || t.bytes !== r.bytes) return null;
  // "Copiado" exige arquivos; não instalado/sem favoritos não podem ter arquivos.
  if ((r.status === "copied" || r.status === "partial") && r.files === 0) return null;
  if ((r.status === "not-installed" || r.status === "no-bookmarks") && r.files > 0) return null;
  return { id: r.id, label: r.label, status: r.status, profiles, files: r.files, bytes: r.bytes, detail: r.detail };
}

function parseFolderResult(v: unknown): FolderResult | null {
  if (!isObj(v) || !text(v.id) || !text(v.label) || !nonNegInt(v.files) || !nonNegInt(v.bytes)) return null;
  return { id: v.id, label: v.label, files: v.files, bytes: v.bytes };
}

export function parseBackupResult(v: unknown): BackupResult | null {
  if (!isObj(v) || !text(v.folder) || !Array.isArray(v.folders) || !Array.isArray(v.browsers) || !Array.isArray(v.failures) || !Array.isArray(v.missing)) return null;
  if (![v.files, v.bytes, v.failed, v.skippedLinks, v.durationMs].every(nonNegInt)) return null;
  if (!v.failures.every((f) => typeof f === "string") || !v.missing.every((m) => typeof m === "string")) return null;
  const folders = v.folders.map(parseFolderResult);
  const browsers = v.browsers.map(parseBrowserResult);
  if (folders.some((f) => f === null) || browsers.some((b) => b === null)) return null;
  const list = folders as FolderResult[];
  const favs = browsers as BrowserResult[];
  if (list.length === 0 && favs.length === 0) return null;
  if (new Set(favs.map((b) => b.id)).size !== favs.length) return null;
  const r = v as unknown as BackupResult;
  // Coerência: os totais são a soma das pastas e dos favoritos, algo foi copiado e as falhas listadas não excedem as contadas.
  const t = sum([...list, ...favs]);
  if (t.files !== r.files || t.bytes !== r.bytes) return null;
  if (r.files === 0 || r.failures.length > r.failed) return null;
  return {
    folder: r.folder,
    folders: list,
    browsers: favs,
    files: r.files,
    bytes: r.bytes,
    failed: r.failed,
    failures: [...r.failures],
    skippedLinks: r.skippedLinks,
    missing: [...r.missing],
    durationMs: r.durationMs,
  };
}
