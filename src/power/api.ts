/** Botão "Reiniciar PC" — chamadas ao backend. No navegador, nada é executado. */
import { detectRuntime } from "../lib/runtime";

export type RestartResult =
  | { status: "ok"; seconds: number }
  /** `code`: ALREADY_SCHEDULED, ACCESS_DENIED, NOTHING_TO_CANCEL, FAILED… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

export type CancelResult = { status: "ok" } | { status: "error"; code: string; message: string } | { status: "unavailable"; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Prazo plausível em segundos; qualquer outro valor descarta a resposta. */
export function parseSeconds(v: unknown): number | null {
  if (!isObj(v) || typeof v.seconds !== "number" || !Number.isSafeInteger(v.seconds)) return null;
  return v.seconds >= 1 && v.seconds <= 600 ? v.seconds : null;
}

const errorOf = (err: unknown): { code: string; message: string } =>
  isObj(err) && typeof err.code === "string" && typeof err.message === "string" ? { code: err.code, message: err.message } : { code: "UNEXPECTED", message: String(err) };

export async function restartPc(): Promise<RestartResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const seconds = parseSeconds(await invoke<unknown>("restart_pc"));
    return seconds !== null ? { status: "ok", seconds } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o reinício não foi confirmado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}

export async function cancelRestart(): Promise<CancelResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("cancel_restart");
    return { status: "ok" };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}
