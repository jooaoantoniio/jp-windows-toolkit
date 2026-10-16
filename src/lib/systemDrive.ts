/**
 * Unidade onde o Windows está instalado, lida pelo backend (`get_system_drive`).
 *
 * Nunca presume "C:". Fora do desktop, ou se a leitura falhar, o estado é
 * `unknown` e a interface deve tratar a unidade como não identificada.
 * A leitura acontece uma vez por sessão (a unidade não muda durante a execução).
 */
import { useEffect, useState } from "react";
import { detectRuntime } from "./runtime";

export type SystemDriveState =
  | { status: "known"; drive: string; windowsDir: string }
  | { status: "unknown"; reason: string };

/** Valida a resposta do backend. Qualquer formato inesperado vira `unknown`. */
export function parseSystemDriveResponse(value: unknown): SystemDriveState {
  if (typeof value === "object" && value !== null) {
    const v = value as Record<string, unknown>;
    if (
      typeof v.drive === "string" &&
      /^[A-Z]:$/.test(v.drive) &&
      typeof v.windowsDir === "string" &&
      v.windowsDir.toUpperCase().startsWith(v.drive)
    ) {
      return { status: "known", drive: v.drive, windowsDir: v.windowsDir };
    }
  }
  return { status: "unknown", reason: "Resposta inesperada do backend ao ler a unidade do Windows." };
}

let cache: Promise<SystemDriveState> | null = null;

async function load(): Promise<SystemDriveState> {
  if (detectRuntime() !== "tauri") {
    return { status: "unknown", reason: "Executando no navegador: a unidade do Windows não pode ser lida." };
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return parseSystemDriveResponse(await invoke<unknown>("get_system_drive"));
  } catch (err) {
    return { status: "unknown", reason: `Falha ao ler a unidade do Windows: ${String(err)}` };
  }
}

export function getSystemDrive(): Promise<SystemDriveState> {
  if (!cache) cache = load();
  return cache;
}

/** Estado da unidade do sistema para componentes. `null` enquanto a leitura não terminou. */
export function useSystemDrive(): SystemDriveState | null {
  const [state, setState] = useState<SystemDriveState | null>(null);
  useEffect(() => {
    let alive = true;
    void getSystemDrive().then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

/** Letra da unidade quando conhecida; `null` quando não identificada. */
export function knownDrive(state: SystemDriveState | null): string | null {
  return state?.status === "known" ? state.drive : null;
}
