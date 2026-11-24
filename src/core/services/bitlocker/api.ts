/** C2 — chamada ao backend (BitLocker, somente leitura). No navegador, nada é lido. */
import { detectRuntime } from "../../lib/runtime";
import type { BitlockerReport } from "./types";
import { parseBitlockerReport } from "./validate";

export type BitlockerResult =
  | { status: "ok"; report: BitlockerReport }
  /** `code`: ELEVATION_REQUIRED, NOT_SUPPORTED, TIMEOUT, READ_FAILED… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

export async function readBitlocker(): Promise<BitlockerResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const report = parseBitlockerReport(await invoke<unknown>("read_bitlocker"));
    return report
      ? { status: "ok", report }
      : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: a leitura do BitLocker foi descartada." };
  } catch (err) {
    if (typeof err === "object" && err !== null) {
      const e = err as Record<string, unknown>;
      if (typeof e.code === "string" && typeof e.message === "string") return { status: "error", code: e.code, message: e.message };
    }
    return { status: "error", code: "UNEXPECTED", message: String(err) };
  }
}
