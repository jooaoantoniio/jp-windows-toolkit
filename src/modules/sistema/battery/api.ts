/** D4 — chamadas ao backend (relatório oficial de bateria do Windows). No navegador, nada é executado. */
import { detectRuntime } from "../../../core/lib/runtime";

export interface BatteryInfo {
  id: string;
  manufacturer: string | null;
  chemistry: string | null;
  /** Capacidade de projeto, em mWh. */
  designMWh: number | null;
  /** Capacidade total atual (carga completa), em mWh. */
  fullChargeMWh: number | null;
  cycleCount: number | null;
}

export interface BatteryReport {
  readAtMs: number;
  computer: string | null;
  batteries: BatteryInfo[];
  htmlPath: string;
}

export type BatteryResult =
  | { status: "ok"; report: BatteryReport }
  /** `code`: NO_BATTERY, INVALID_DESTINATION, TIMEOUT, RUN_FAILED… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

export type OpenResult = { status: "ok"; path: string } | { status: "error"; message: string } | { status: "unavailable"; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";
const numOrNull = (v: unknown): v is number | null => v === null || (typeof v === "number" && Number.isSafeInteger(v) && v >= 0);

/** Reconstrói só os campos conhecidos; formato incoerente descarta o relatório inteiro. */
export function parseBatteryReport(v: unknown): BatteryReport | null {
  if (!isObj(v) || !numOrNull(v.readAtMs) || v.readAtMs === null || !strOrNull(v.computer) || typeof v.htmlPath !== "string" || v.htmlPath.trim() === "") return null;
  if (!Array.isArray(v.batteries) || v.batteries.length === 0) return null;
  const batteries: BatteryInfo[] = [];
  for (const b of v.batteries) {
    if (!isObj(b) || typeof b.id !== "string" || b.id.trim() === "") return null;
    if (!strOrNull(b.manufacturer) || !strOrNull(b.chemistry) || !numOrNull(b.designMwh) || !numOrNull(b.fullChargeMwh) || !numOrNull(b.cycleCount)) return null;
    batteries.push({ id: b.id, manufacturer: b.manufacturer, chemistry: b.chemistry, designMWh: b.designMwh, fullChargeMWh: b.fullChargeMwh, cycleCount: b.cycleCount });
  }
  return { readAtMs: v.readAtMs, computer: v.computer, batteries, htmlPath: v.htmlPath };
}

const errorOf = (err: unknown): { code: string; message: string } =>
  isObj(err) && typeof err.code === "string" && typeof err.message === "string" ? { code: err.code, message: err.message } : { code: "UNEXPECTED", message: String(err) };

export async function generateBatteryReport(destination: string): Promise<BatteryResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const report = parseBatteryReport(await invoke<unknown>("generate_battery_report", { destination }));
    return report ? { status: "ok", report } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o relatório de bateria foi descartado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}

export async function openBatteryReport(): Promise<OpenResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await invoke<unknown>("open_battery_report");
    return typeof path === "string" ? { status: "ok", path } : { status: "error", message: "Resposta inválida do backend." };
  } catch (err) {
    return { status: "error", message: errorOf(err).message };
  }
}
