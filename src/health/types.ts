/** A6 — tipos da leitura de saúde dos discos (espelham `src-tauri/src/health/mod.rs`). */

export type SmartStatus = "available" | "unsupported" | "needsAdmin" | "error";
export type SmartSource = "ata-smart" | "nvme-log";

/** Cada campo é null quando o disco NÃO informou o dado (nunca 0 no lugar de "não informado"). */
export interface HealthMetrics {
  temperatureC: number | null;
  powerOnHours: number | null;
  powerCycles: number | null;
  reallocatedSectors: number | null;
  pendingSectors: number | null;
  uncorrectableSectors: number | null;
  reportedUncorrectable: number | null;
  crcErrors: number | null;
  mediaErrors: number | null;
  unsafeShutdowns: number | null;
  percentageUsed: number | null;
  availableSpare: number | null;
  criticalWarning: number | null;
}

export interface SmartAttribute {
  id: number;
  name: string | null;
  current: number;
  worst: number;
  raw: number;
}

export interface SmartReading {
  status: SmartStatus;
  source: SmartSource | null;
  predictFailure: boolean | null;
  metrics: HealthMetrics;
  attributes: SmartAttribute[];
  detail: string | null;
  errorCode: number | null;
}

export interface DiskHealth {
  number: number;
  model: string | null;
  vendor: string | null;
  sizeBytes: number;
  bus: string | null;
  mediaType: "HDD" | "SSD" | "Desconhecido";
  removable: boolean | null;
  smart: SmartReading;
}

export interface DiskHealthReport {
  readAtMs: number;
  /** O app está rodando como administrador? null = não foi possível saber. */
  elevated: boolean | null;
  disks: DiskHealth[];
}

export const METRIC_KEYS = [
  "temperatureC",
  "powerOnHours",
  "powerCycles",
  "reallocatedSectors",
  "pendingSectors",
  "uncorrectableSectors",
  "reportedUncorrectable",
  "crcErrors",
  "mediaErrors",
  "unsafeShutdowns",
  "percentageUsed",
  "availableSpare",
  "criticalWarning",
] as const satisfies readonly (keyof HealthMetrics)[];
