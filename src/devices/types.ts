/** B2 — formatos recebidos do backend (ver `src-tauri/src/devices/mod.rs`). */

export type DeviceStatus = "ok" | "problem" | "disabled" | "disconnected" | "unknown";

export interface DeviceInfo {
  /** ID da instância PnP (único). */
  instanceId: string;
  name: string;
  /** Nome da classe exibido pelo Windows (ex.: "Adaptadores de rede"). */
  className: string | null;
  /** Nome interno da classe (ex.: "Net"). */
  classId: string | null;
  manufacturer: string | null;
  driverProvider: string | null;
  driverVersion: string | null;
  /** "AAAA-MM-DD". */
  driverDate: string | null;
  driverInf: string | null;
  service: string | null;
  location: string | null;
  hardwareIds: string[];
  status: DeviceStatus;
  problemCode: number | null;
  problemText: string | null;
  present: boolean;
  /** Oculto por padrão no Gerenciador de Dispositivos. */
  hidden: boolean;
}

export interface DeviceReport {
  readAtMs: number;
  elevated: boolean | null;
  devices: DeviceInfo[];
  /** Dispositivos que o Windows listou, mas que não puderam ser lidos. */
  skipped: number;
}
