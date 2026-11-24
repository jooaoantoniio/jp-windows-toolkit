/** B4 — chamada ao backend (licença do Windows, somente leitura). No navegador, nada é lido. */
import { detectRuntime } from "../../lib/runtime";
import type { LicenseInfo } from "./types";
import { parseLicense } from "./validate";

export type LicenseResult =
  | { status: "ok"; license: LicenseInfo }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export async function readLicense(): Promise<LicenseResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const license = parseLicense(await invoke<unknown>("read_license"));
    return license ? { status: "ok", license } : { status: "error", message: "Resposta inválida do backend: a leitura da licença foi descartada." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}
