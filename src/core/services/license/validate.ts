/**
 * B4 — validação da resposta do backend. O objeto é reconstruído só com os campos conhecidos:
 * qualquer campo extra (ex.: uma chave de produto enviada por engano) nunca chega à interface.
 * Formato incoerente descarta a leitura inteira.
 */
import type { LicenseInfo, LicenseStatus } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const optText = (v: unknown): v is string | null => v === null || (typeof v === "string" && v.trim() !== "");
const STATUSES: readonly LicenseStatus[] = ["licensed", "unlicensed", "grace", "notification", "unknown"];

/** Estado esperado para cada código do Windows (SLLICENSINGSTATUS). */
const KIND_OF_CODE: Record<number, LicenseStatus> = { 0: "unlicensed", 1: "licensed", 2: "grace", 3: "grace", 4: "grace", 5: "notification", 6: "grace" };

export function parseLicense(v: unknown): LicenseInfo | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !nonNegInt(v.statusCode) || !nonNegInt(v.items)) return null;
  const status = STATUSES.find((s) => s === v.status);
  if (!status) return null;
  const texts = [v.computer, v.productName, v.editionId, v.displayVersion, v.build, v.channelRaw, v.channel];
  if (!texts.every(optText)) return null;
  if (!(v.remainingMinutes === null || nonNegInt(v.remainingMinutes)) || !(v.reasonCode === null || nonNegInt(v.reasonCode))) return null;
  if (!(v.firmwareKey === null || typeof v.firmwareKey === "boolean")) return null;
  // Coerência: o estado tem de corresponder ao código; licenciado não traz código de motivo; só há canal junto do nome bruto.
  if ((KIND_OF_CODE[v.statusCode] ?? "unknown") !== status) return null;
  if (status === "licensed" && v.reasonCode !== null) return null;
  if ((v.channel === null) !== (v.channelRaw === null)) return null;
  return {
    readAtMs: v.readAtMs,
    computer: v.computer as string | null,
    productName: v.productName as string | null,
    editionId: v.editionId as string | null,
    displayVersion: v.displayVersion as string | null,
    build: v.build as string | null,
    status,
    statusCode: v.statusCode,
    channelRaw: v.channelRaw as string | null,
    channel: v.channel as string | null,
    remainingMinutes: v.remainingMinutes as number | null,
    reasonCode: v.reasonCode as number | null,
    firmwareKey: v.firmwareKey as boolean | null,
    items: v.items,
  };
}
