/** A6 — chamada ao backend (somente leitura). No navegador, nada é lido. */
import { detectRuntime } from "../../lib/runtime";
import type { DiskHealthReport } from "./types";
import { parseDiskHealthReport } from "./validate";

export type HealthResult =
  | { status: "ok"; report: DiskHealthReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export async function readDiskHealth(): Promise<HealthResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const report = parseDiskHealthReport(await invoke<unknown>("read_disk_health"));
    return report ? { status: "ok", report } : { status: "error", message: "Resposta inválida do backend para a leitura dos discos." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}
