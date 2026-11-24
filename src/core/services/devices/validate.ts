/**
 * B2 — validação da resposta do backend. Os objetos são reconstruídos só com os campos conhecidos;
 * formato inesperado ou incoerente descarta a leitura inteira (nada é exibido parcialmente).
 */
import type { DeviceInfo, DeviceReport, DeviceStatus } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const optStr = (v: unknown): v is string | null => v === null || typeof v === "string";
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const STATUSES: readonly DeviceStatus[] = ["ok", "problem", "disabled", "disconnected", "unknown"];
const STR_FIELDS = ["className", "classId", "manufacturer", "driverProvider", "driverVersion", "driverInf", "service", "location"] as const;

function parseDevice(v: unknown): DeviceInfo | null {
  if (!isObj(v) || !text(v.instanceId) || !text(v.name)) return null;
  const status = STATUSES.find((s) => s === v.status);
  if (!status || typeof v.present !== "boolean" || typeof v.hidden !== "boolean") return null;
  if (!STR_FIELDS.every((k) => optStr(v[k]))) return null;
  if (!(v.driverDate === null || (typeof v.driverDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.driverDate)))) return null;
  if (!Array.isArray(v.hardwareIds) || !v.hardwareIds.every(text)) return null;
  if (!(v.problemCode === null || nonNegInt(v.problemCode)) || !optStr(v.problemText)) return null;
  // Coerência: código e explicação andam juntos; "ok" nunca tem problema; "desconectado" não está presente
  // (ou tem o código 45, "não conectado").
  if ((v.problemCode === null) !== (v.problemText === null)) return null;
  if (status === "ok" && (v.problemCode !== null || !v.present)) return null;
  if (status === "disconnected" && v.present && v.problemCode !== 45) return null;
  if ((status === "problem" || status === "disabled") && v.problemCode === null && !v.present) return null;

  const out = {
    instanceId: v.instanceId,
    name: v.name,
    driverDate: v.driverDate,
    hardwareIds: [...v.hardwareIds],
    status,
    problemCode: v.problemCode,
    problemText: v.problemText,
    present: v.present,
    hidden: v.hidden,
  } as DeviceInfo;
  for (const k of STR_FIELDS) out[k] = v[k] as string | null;
  return out;
}

export function parseDeviceReport(v: unknown): DeviceReport | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !nonNegInt(v.skipped) || !Array.isArray(v.devices)) return null;
  if (!(v.elevated === null || typeof v.elevated === "boolean")) return null;
  const devices: DeviceInfo[] = [];
  const ids = new Set<string>();
  for (const d of v.devices) {
    const p = parseDevice(d);
    if (!p || ids.has(p.instanceId)) return null; // inválido ou duplicado: leitura descartada
    ids.add(p.instanceId);
    devices.push(p);
  }
  return { readAtMs: v.readAtMs, elevated: v.elevated, devices, skipped: v.skipped };
}
