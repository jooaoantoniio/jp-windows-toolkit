/** B2 — chamada ao backend (inventário PnP, somente leitura). No navegador, nada é lido. */
import { detectRuntime } from "../../lib/runtime";
import type { DeviceReport } from "./types";
import { parseDeviceReport } from "./validate";

export type DeviceResult =
  | { status: "ok"; report: DeviceReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export async function listDevices(): Promise<DeviceResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: "Disponível apenas no aplicativo desktop." };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const report = parseDeviceReport(await invoke<unknown>("list_devices"));
    return report ? { status: "ok", report } : { status: "error", message: "Resposta inválida do backend: a lista de dispositivos foi descartada." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}
