/** A4 — formatos recebidos do backend (ver `src-tauri/src/drivers/mod.rs`). */

export interface DestinationCheck {
  status: "ok" | "invalid";
  detail: string | null;
  freeBytes: number | null;
  totalBytes: number | null;
  onSystemDrive: boolean;
}

export interface DriverEstimate {
  /** Pacotes de terceiros (oem*.inf) instalados. */
  packages: number;
  /** Tamanho somado no DriverStore. */
  bytes: number;
  /** Espaço exigido no destino para iniciar (com folga). */
  requiredBytes: number;
}

export interface BackupCheck {
  elevated: boolean | null;
  destination: DestinationCheck | null;
  estimate: DriverEstimate | null;
  enoughSpace: boolean | null;
  running: boolean;
}

export interface ExportResult {
  /** Pasta criada para este backup. */
  folder: string;
  packages: number;
  infFiles: number;
  bytes: number;
  dismTotal: number | null;
  logPath: string;
  durationMs: number;
}
