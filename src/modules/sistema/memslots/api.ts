/**
 * B1 — slots de memória RAM (ver `src-tauri/src/memslots/mod.rs`). Somente leitura; no navegador, nada é lido.
 * A resposta do backend é validada e reconstruída só com os campos conhecidos.
 */
import { detectRuntime } from "../../../core/lib/runtime";

export interface MemoryModule {
  /** Nome do slot na placa-mãe (ex.: "DIMM A1"); `null` = não informado. */
  slot: string | null;
  capacityBytes: number | null;
  /** Velocidade nominal (MHz); `null` = não informada. */
  speedMhz: number | null;
  /** Velocidade em uso agora (MHz); `null` = não informada. */
  configuredSpeedMhz: number | null;
}

export interface MemorySlots {
  /** `null` quando o Windows não informa (ou informa menos slots do que pentes). */
  totalSlots: number | null;
  installed: number;
  freeSlots: number | null;
  modules: MemoryModule[];
}

export type MemorySlotsResult =
  | { status: "ok"; slots: MemorySlots }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const positive = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, 80) : null);

export function parseMemorySlots(v: unknown): MemorySlots | null {
  if (!isObj(v) || !Array.isArray(v.modules)) return null;
  const installed = count(v.installed);
  if (installed === null || installed !== v.modules.length || installed > 64) return null;
  const modules: MemoryModule[] = [];
  for (const m of v.modules) {
    if (!isObj(m)) return null;
    modules.push({ slot: text(m.slot), capacityBytes: positive(m.capacityBytes), speedMhz: positive(m.speedMhz), configuredSpeedMhz: positive(m.configuredSpeedMhz) });
  }
  const totalSlots = count(v.totalSlots);
  const freeSlots = count(v.freeSlots);
  // Coerência: com total conhecido, livres = total − instalados; sem total, não há livres.
  if (totalSlots !== null ? freeSlots !== totalSlots - installed || totalSlots < installed : freeSlots !== null) return null;
  return { totalSlots, installed, freeSlots, modules };
}

export async function readMemorySlots(): Promise<MemorySlotsResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const slots = parseMemorySlots(await invoke<unknown>("read_memory_slots"));
    return slots ? { status: "ok", slots } : { status: "error", message: "Resposta inválida do backend: a leitura dos slots de memória foi descartada." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}
