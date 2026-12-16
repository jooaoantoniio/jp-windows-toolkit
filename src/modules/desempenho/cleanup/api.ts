/**
 * C10 — chamada ao backend: só o script de limpeza (`limpeza.bat`). No navegador, nada é executado.
 * A limpeza por categoria e a otimização das unidades são da C4 (ver `src/modules/desempenho/api.ts`).
 */
import { detectRuntime } from "../../../core/lib/runtime";

export type ApiResult<T> =
  | { status: "ok"; value: T }
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Executa o script de limpeza (limpeza.bat) em uma janela de console e espera o fim. */
export async function runCleanupScript(): Promise<ApiResult<null>> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke<unknown>("run_cleanup_script");
    return { status: "ok", value: null };
  } catch (err) {
    if (isObj(err) && typeof err.code === "string" && typeof err.message === "string") return { status: "error", code: err.code, message: err.message };
    return { status: "error", code: "UNEXPECTED", message: String(err) };
  }
}
