/**
 * B1 — copiar e salvar o resumo. Salvar usa o diálogo "Salvar como" do Windows (só no desktop);
 * o arquivo é gravado apenas no local escolhido pelo técnico.
 */
import { detectRuntime } from "../../lib/runtime";

export type SaveResult =
  | { status: "saved"; path: string }
  | { status: "cancelled" }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export async function saveReport(content: string, suggestedName: string): Promise<SaveResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Salvar em arquivo está disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await invoke<string | null>("save_text_report", { content, suggestedName });
    return path ? { status: "saved", path } : { status: "cancelled" };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}

export type CopyResult = { ok: true } | { ok: false; message: string };

export async function copyReport(content: string): Promise<CopyResult> {
  try {
    await navigator.clipboard.writeText(content);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: `Não foi possível copiar: ${String(err)}` };
  }
}
