/** B4 (ativação) — chamadas ao backend (ativação SOMENTE oficial). No navegador, nada é executado. */
import { detectRuntime } from "../../../core/lib/runtime";

export interface ActivationAttempt {
  /** 0 = o script terminou sem erro; o estado real da ativação vem da leitura da licença (B4). */
  exitCode: number | null;
  /** Mensagem curta do Windows (sem chaves). */
  message: string;
}

export type ActivationResult =
  | { status: "ok"; attempt: ActivationAttempt }
  /** `code`: ELEVATION_REQUIRED, TIMEOUT, RUN_FAILED… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

export type OpenResult = { status: "ok" } | { status: "error"; message: string } | { status: "unavailable"; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reconstrói só os campos conhecidos; formato incoerente descarta a resposta. */
export function parseAttempt(v: unknown): ActivationAttempt | null {
  if (!isObj(v) || typeof v.message !== "string") return null;
  if (!(v.exitCode === null || (typeof v.exitCode === "number" && Number.isSafeInteger(v.exitCode)))) return null;
  return { exitCode: v.exitCode, message: v.message.slice(0, 600) };
}

const errorOf = (err: unknown): { code: string; message: string } =>
  isObj(err) && typeof err.code === "string" && typeof err.message === "string" ? { code: err.code, message: err.message } : { code: "UNEXPECTED", message: String(err) };

export async function openActivationSettings(): Promise<OpenResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("open_activation_settings");
    return { status: "ok" };
  } catch (err) {
    return { status: "error", message: errorOf(err).message };
  }
}

export async function tryOnlineActivation(): Promise<ActivationResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const attempt = parseAttempt(await invoke<unknown>("try_online_activation"));
    return attempt ? { status: "ok", attempt } : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o resultado da ativação foi descartado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}

export type EditionResult =
  | { status: "ok" }
  /** `code`: ELEVATION_REQUIRED, ALREADY_PRO, NOT_SUPPORTED, RUN_FAILED… */
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

/** Inicia a troca de edição Home → Pro (chave genérica da Microsoft; NÃO ativa o Windows). */
export async function changeEditionToPro(): Promise<EditionResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const r = await invoke<unknown>("change_edition_to_pro");
    return isObj(r) && r.started === true
      ? { status: "ok" }
      : { status: "error", code: "INVALID_RESPONSE", message: "Resposta inválida do backend: o resultado da troca de edição foi descartado." };
  } catch (err) {
    return { status: "error", ...errorOf(err) };
  }
}
