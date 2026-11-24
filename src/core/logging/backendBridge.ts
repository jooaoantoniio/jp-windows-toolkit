/**
 * Ponte para eventos de log vindos do backend Rust.
 *
 * Contrato: o backend emite o evento `BACKEND_LOG_EVENT` com um payload no
 * formato `BackendLogPayload` (ver `src-tauri/src/logging.rs`). Esta camada só
 * ESCUTA eventos; ela não executa comandos nem chama o sistema operacional.
 */
import { detectRuntime } from "../lib/runtime";
import type { LogLevel } from "../types";
import { isLogLevel } from "./levels";

export const BACKEND_LOG_EVENT = "toolkit:log";

export interface BackendLogPayload {
  level: LogLevel;
  message: string;
  /** Ex.: "saude-hd", "backup-drivers". Permite agrupar eventos de uma operação. */
  operation?: string;
  /** Milissegundos desde 1970 (UTC), gerado no backend. */
  timestamp?: number;
}

export function isBackendLogPayload(value: unknown): value is BackendLogPayload {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isLogLevel(v.level) &&
    typeof v.message === "string" &&
    (v.operation === undefined || typeof v.operation === "string") &&
    (v.timestamp === undefined || typeof v.timestamp === "number")
  );
}

/**
 * Inscreve um callback para receber logs do backend.
 * Fora do Tauri (navegador) não faz nada. Retorna a função para cancelar a inscrição.
 */
export async function subscribeBackendLogs(
  onEvent: (payload: BackendLogPayload) => void,
  onInvalid?: (raw: unknown) => void,
): Promise<() => void> {
  if (detectRuntime() !== "tauri") return () => {};

  const { listen } = await import("@tauri-apps/api/event");
  return listen<unknown>(BACKEND_LOG_EVENT, (event) => {
    if (isBackendLogPayload(event.payload)) onEvent(event.payload);
    else onInvalid?.(event.payload);
  });
}
