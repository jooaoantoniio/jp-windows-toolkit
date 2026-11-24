/** B3 — chamada ao backend (programas instalados, somente leitura). No navegador, nada é lido. */
import { detectRuntime } from "../../lib/runtime";
import type { ProgramReport } from "./types";
import { parseProgramReport } from "./validate";

export type ProgramResult =
  | { status: "ok"; report: ProgramReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export async function listPrograms(): Promise<ProgramResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const report = parseProgramReport(await invoke<unknown>("list_programs"));
    return report ? { status: "ok", report } : { status: "error", message: "Resposta inválida do backend: a lista de programas foi descartada." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}
