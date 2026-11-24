/** B6 — chamada ao backend (Log de Eventos, somente leitura). No navegador, nada é lido. */
import { detectRuntime } from "../../../core/lib/runtime";
import type { EventReport, PeriodDays } from "./types";
import { parseEventReport } from "./validate";

export type EventsResult =
  | { status: "ok"; report: EventReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export async function readEvents(days: PeriodDays, warnings: boolean): Promise<EventsResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const report = parseEventReport(await invoke<unknown>("read_critical_events", { days, warnings }));
    if (!report) return { status: "error", message: "Resposta inválida do backend: a leitura dos eventos foi descartada." };
    if (report.days !== days || report.warnings !== warnings) return { status: "error", message: "O backend respondeu para um período diferente do pedido; a leitura foi descartada." };
    return { status: "ok", report };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}
