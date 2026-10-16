/** A2 — tipos da fase de identificação (espelham `src-tauri/src/media/mod.rs`). */

export interface IsoInfo {
  fileName: string;
  sizeBytes: number;
  format: "ISO 9660 + UDF" | "UDF" | "ISO 9660";
  volumeLabel: string | null;
  /** Unidade onde a ISO está (ex.: "C:"); null para caminhos de rede. */
  drive: string | null;
}

export interface MediaVolume {
  letter: string;
  label: string | null;
  fileSystem: string | null;
  totalBytes: number;
  freeBytes: number;
}

export interface MediaDevice {
  number: number;
  model: string | null;
  sizeBytes: number;
  bus: string | null;
  removable: boolean | null;
  /** Número de série informado pelo dispositivo; null = não disponível. */
  serialNumber: string | null;
  /** ID da instância PnP do disco; null = não disponível. */
  pnpId: string | null;
  volumes: MediaVolume[];
  isSystemDisk: boolean;
  holdsIso: boolean;
  /** Calculado pelo backend com regras explícitas. */
  eligible: boolean;
  reasons: string[];
  warnings: string[];
}

export interface MediaListing {
  readAtMs: number;
  systemDisk: number | null;
  isoDisk: number | null;
  devices: MediaDevice[];
}
