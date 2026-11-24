/**
 * B5 — chamadas ao backend. No navegador, nada é lido nem enviado.
 * O teste de conectividade não recebe endereços da interface: os alvos são escolhidos pelo backend.
 */
import { detectRuntime } from "../../../core/lib/runtime";
import type { AdapterReport, ConnectivityReport } from "./types";
import { parseAdapterReport, parseConnectivityReport } from "./validate";

const BROWSER = "Disponível apenas no aplicativo desktop.";

export type AdaptersResult =
  | { status: "ok"; report: AdapterReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

export type TestResultState =
  | { status: "ok"; report: ConnectivityReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

async function invoke<T>(cmd: string): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd);
}

export async function listAdapters(): Promise<AdaptersResult> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const report = parseAdapterReport(await invoke<unknown>("list_network_adapters"));
    return report ? { status: "ok", report } : { status: "error", message: "Resposta inválida do backend: a lista de adaptadores foi descartada." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}

export async function runConnectivityTest(): Promise<TestResultState> {
  if (detectRuntime() !== "tauri") return { status: "unavailable", message: BROWSER };
  try {
    const report = parseConnectivityReport(await invoke<unknown>("run_connectivity_test"));
    return report ? { status: "ok", report } : { status: "error", message: "Resposta inválida do backend: o resultado do teste foi descartado." };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}
