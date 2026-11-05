/** Programas INCLUÍDOS no app (AnyDesk e 3DP Chip): o backend grava a cópia, confere a assinatura e abre. */
import { EMBEDDED_PROGRAMS, type EmbeddedId } from "../data/embeddedPrograms";
import { detectRuntime } from "../lib/runtime";

export interface OpenedProgram {
  id: EmbeddedId;
  name: string;
  path: string;
  bytes: number;
  signer: string;
  version: string | null;
}

export type OpenResult =
  | { status: "ok"; opened: OpenedProgram }
  /** `code`: VERIFICATION_FAILED, WRITE_FAILED, LAUNCH_FAILED… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reconstrói só os campos conhecidos; programa ou assinante diferente do esperado descarta a resposta. */
export function parseOpened(v: unknown, expected: EmbeddedId): OpenedProgram | null {
  if (!isObj(v) || v.id !== expected) return null;
  const spec = EMBEDDED_PROGRAMS[expected];
  if (typeof v.path !== "string" || v.path.trim() === "") return null;
  if (typeof v.bytes !== "number" || !Number.isSafeInteger(v.bytes) || v.bytes <= 0) return null;
  if (v.signer !== spec.signer) return null;
  return { id: expected, name: spec.name, path: v.path, bytes: v.bytes, signer: spec.signer, version: typeof v.version === "string" ? v.version : null };
}

const errorOf = (err: unknown): { code: string; message: string } =>
  isObj(err) && typeof err.code === "string" && typeof err.message === "string" ? { code: err.code, message: err.message } : { code: "UNEXPECTED", message: String(err) };

export async function openEmbeddedProgram(id: EmbeddedId): Promise<OpenResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const opened = parseOpened(await invoke<unknown>("open_embedded_program", { id }), id);
    return opened ? { status: "ok", opened } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o resultado foi descartado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}
