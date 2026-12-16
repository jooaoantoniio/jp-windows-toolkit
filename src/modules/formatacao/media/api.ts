/**
 * A2 — chamadas ao backend (somente leitura). No navegador, nada é lido.
 * A interface nunca envia caminhos de arquivo: a ISO fica guardada no backend.
 */
import { detectRuntime } from "../../../core/lib/runtime";
import type { IsoInfo, MediaListing } from "./types";
import { parseIsoInfo, parseMediaListing } from "./validate";

const BROWSER = "Disponível apenas no aplicativo desktop.";

export type IsoResult =
  | { status: "selected"; iso: IsoInfo }
  | { status: "cancelled" }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export type ListingResult =
  | { status: "ok"; listing: MediaListing }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

async function invoke<T>(cmd: string): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd);
}

export async function selectIso(): Promise<IsoResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const raw = await invoke<unknown>("select_iso");
    if (raw === null) return { status: "cancelled" };
    const iso = parseIsoInfo(raw);
    return iso ? { status: "selected", iso } : { status: "error", message: "Resposta inválida do backend para a ISO." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}

export async function clearIso(): Promise<void> {
  if (detectRuntime() !== "tauri") return;
  try {
    await invoke<void>("clear_iso");
  } catch {
    // Sem efeito colateral: a lista seguinte refletirá o estado do backend.
  }
}

export async function listMediaCandidates(): Promise<ListingResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const listing = parseMediaListing(await invoke<unknown>("list_media_candidates"));
    return listing
      ? { status: "ok", listing }
      : { status: "error", message: "Resposta inválida do backend: a lista de dispositivos foi descartada." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}
