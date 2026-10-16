import type { RuntimeKind } from "../types";

/** Indica se a interface está rodando dentro da janela do Tauri ou num navegador comum. */
export function detectRuntime(): RuntimeKind {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window ? "tauri" : "browser";
}

/** Chama o comando de teste do backend. Retorna `null` fora do Tauri. */
export async function pingBackend(): Promise<string | null> {
  if (detectRuntime() !== "tauri") return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string>("ping");
}
