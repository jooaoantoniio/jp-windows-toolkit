/**
 * A6 — validação da resposta do backend. Os objetos são reconstruídos só com os campos conhecidos.
 * Formato inesperado ou incoerente (ex.: "não suportado" com valores) é tratado como erro:
 * nada é exibido parcialmente nem "corrigido".
 */
import { METRIC_KEYS, type DiskHealth, type DiskHealthReport, type HealthMetrics, type SmartAttribute, type SmartReading } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const optStr = (v: unknown): v is string | null => v === null || typeof v === "string";
const byte = (v: unknown): v is number => nonNegInt(v) && v <= 255;
const STATUSES = ["available", "unsupported", "needsAdmin", "error"] as const;
const SOURCES = ["ata-smart", "nvme-log"] as const;
const MEDIA = ["HDD", "SSD", "Desconhecido"] as const;

function parseMetrics(v: unknown): HealthMetrics | null {
  if (!isObj(v)) return null;
  const out: Partial<HealthMetrics> = {};
  for (const k of METRIC_KEYS) {
    const x = v[k];
    if (x === null) out[k] = null;
    else if (k === "temperatureC" ? Number.isInteger(x) && (x as number) >= -40 && (x as number) <= 150 : nonNegInt(x)) out[k] = x as number;
    else return null; // ausente (undefined) também é recusado: o backend sempre envia null explícito
  }
  return out as HealthMetrics;
}

function parseAttribute(v: unknown): SmartAttribute | null {
  if (!isObj(v) || !byte(v.id) || v.id === 0 || !optStr(v.name) || !byte(v.current) || !byte(v.worst) || !nonNegInt(v.raw)) return null;
  return { id: v.id, name: v.name, current: v.current, worst: v.worst, raw: v.raw };
}

function parseSmart(v: unknown): SmartReading | null {
  if (!isObj(v)) return null;
  const status = STATUSES.find((s) => s === v.status);
  const metrics = parseMetrics(v.metrics);
  if (!status || !metrics || !Array.isArray(v.attributes) || !optStr(v.detail)) return null;
  if (!(v.errorCode === null || nonNegInt(v.errorCode))) return null;
  if (!(v.predictFailure === null || typeof v.predictFailure === "boolean")) return null;
  const attributes = v.attributes.map(parseAttribute);
  if (attributes.some((a) => a === null)) return null;
  const source = v.source === null ? null : SOURCES.find((s) => s === v.source);
  if (source === undefined) return null;

  if (status === "available") {
    if (source === null) return null;
  } else {
    // Sem dados: nenhum valor, atributo ou indicador pode vir junto; precisa de explicação.
    const hasValue = METRIC_KEYS.some((k) => metrics[k] !== null);
    if (hasValue || attributes.length > 0 || v.predictFailure !== null || source !== null || !v.detail) return null;
  }
  return {
    status,
    source,
    predictFailure: v.predictFailure as boolean | null,
    metrics,
    attributes: attributes as SmartAttribute[],
    detail: v.detail,
    errorCode: v.errorCode as number | null,
  };
}

function parseDisk(v: unknown): DiskHealth | null {
  if (!isObj(v) || !nonNegInt(v.number) || !optStr(v.model) || !optStr(v.vendor) || !nonNegInt(v.sizeBytes) || !optStr(v.bus)) return null;
  const mediaType = MEDIA.find((m) => m === v.mediaType);
  if (!mediaType || !(v.removable === null || typeof v.removable === "boolean")) return null;
  const smart = parseSmart(v.smart);
  if (!smart) return null;
  return {
    number: v.number,
    model: v.model,
    vendor: v.vendor,
    sizeBytes: v.sizeBytes,
    bus: v.bus,
    mediaType,
    removable: v.removable as boolean | null,
    smart,
  };
}

export function parseDiskHealthReport(v: unknown): DiskHealthReport | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !Array.isArray(v.disks)) return null;
  if (!(v.elevated === null || typeof v.elevated === "boolean")) return null;
  const disks = v.disks.map(parseDisk);
  if (disks.some((d) => d === null)) return null;
  const list = disks as DiskHealth[];
  if (new Set(list.map((d) => d.number)).size !== list.length) return null;
  return { readAtMs: v.readAtMs, elevated: v.elevated as boolean | null, disks: list };
}
