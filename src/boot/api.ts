/** A3 — chamada ao backend (somente leitura do BCD). No navegador, nada é lido. */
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
