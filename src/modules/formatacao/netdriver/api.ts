/** D8 — chamadas ao backend (backup do driver de rede, somente cópia). No navegador, nada é executado. */
import { detectRuntime } from "../../../core/lib/runtime";

export interface NetDriver {
  /** Nome do pacote, ex.: "oem12.inf". */
  inf: string;
  provider: string | null;
  version: string | null;
  /** "AAAA-MM-DD". */
  date: string | null;
  adapters: string[];
  /** Pacote de terceiros (oemNN.inf): o único tipo que é exportado. */
  thirdParty: boolean;
}

export interface NetDriverReport {
  readAtMs: number;
  elevated: boolean | null;
  drivers: NetDriver[];
  skipped: number;
}

export interface ExportedDriver {
  inf: string;
  ok: boolean;
  infFiles: number;
  message: string;
}

export interface NetExportResult {
  folder: string;
  drivers: ExportedDriver[];
  bytes: number;
}

export type ListResult =
  | { status: "ok"; report: NetDriverReport }
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

export type ExportResult =
  | { status: "ok"; result: NetExportResult }
  /** `code`: ELEVATION_REQUIRED, INVALID_DESTINATION, NOTHING_TO_EXPORT, TIMEOUT… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

export type OpenResult = { status: "ok"; path: string } | { status: "error"; message: string } | { status: "unavailable"; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const INF = /^[A-Za-z0-9_.\-]+\.inf$/i;

/** Reconstrói só os campos conhecidos; formato incoerente descarta a leitura inteira. */
export function parseNetDriverReport(v: unknown): NetDriverReport | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !nonNegInt(v.skipped) || !Array.isArray(v.drivers)) return null;
  if (!(v.elevated === null || typeof v.elevated === "boolean")) return null;
  const drivers: NetDriver[] = [];
  for (const d of v.drivers) {
    if (!isObj(d) || typeof d.inf !== "string" || !INF.test(d.inf) || typeof d.thirdParty !== "boolean") return null;
    if (!strOrNull(d.provider) || !strOrNull(d.version) || !strOrNull(d.date)) return null;
    if (!Array.isArray(d.adapters) || d.adapters.length === 0 || d.adapters.some((a) => typeof a !== "string" || a.trim() === "")) return null;
    // Coerência: só pacote no formato oemNN.inf é "de terceiros".
    if (d.thirdParty !== /^oem\d+\.inf$/i.test(d.inf)) return null;
    drivers.push({ inf: d.inf, provider: d.provider, version: d.version, date: d.date, adapters: d.adapters as string[], thirdParty: d.thirdParty });
  }
  if (new Set(drivers.map((d) => d.inf.toLowerCase())).size !== drivers.length) return null;
  return { readAtMs: v.readAtMs, elevated: v.elevated, drivers, skipped: v.skipped };
}

export function parseNetExportResult(v: unknown): NetExportResult | null {
  if (!isObj(v) || typeof v.folder !== "string" || v.folder.trim() === "" || !nonNegInt(v.bytes) || !Array.isArray(v.drivers) || v.drivers.length === 0) return null;
  const drivers: ExportedDriver[] = [];
  for (const d of v.drivers) {
    if (!isObj(d) || typeof d.inf !== "string" || !/^oem\d+\.inf$/i.test(d.inf) || typeof d.ok !== "boolean" || !nonNegInt(d.infFiles) || typeof d.message !== "string") return null;
    if (d.ok && d.infFiles === 0) return null; // "ok" sem nenhum .inf copiado é incoerente
    drivers.push({ inf: d.inf, ok: d.ok, infFiles: d.infFiles, message: d.message.slice(0, 300) });
  }
  return { folder: v.folder, drivers, bytes: v.bytes };
}

const errorOf = (err: unknown): { code: string; message: string } =>
  isObj(err) && typeof err.code === "string" && typeof err.message === "string" ? { code: err.code, message: err.message } : { code: "UNEXPECTED", message: String(err) };

export async function listNetworkDrivers(): Promise<ListResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const report = parseNetDriverReport(await invoke<unknown>("list_network_drivers"));
    return report ? { status: "ok", report } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: a leitura dos adaptadores foi descartada." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}

export async function exportNetworkDrivers(destination: string): Promise<ExportResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const result = parseNetExportResult(await invoke<unknown>("export_network_drivers", { destination }));
    return result ? { status: "ok", result } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o backup não foi confirmado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}

export async function openNetdriverFolder(): Promise<OpenResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await invoke<unknown>("open_netdriver_folder");
    return typeof path === "string" ? { status: "ok", path } : { status: "error", message: "Resposta inválida do backend." };
  } catch (err) {
    return { status: "error", message: errorOf(err).message };
  }
}
