/**
 * Contrato de dados do diagnóstico do sistema.
 *
 * Cada categoria é uma `Reading`: ou tem um valor, ou explica por que está
 * indisponível. Nunca há valor "padrão" inventado para preencher lacunas.
 * Campos internos `null` significam "não informado pelo sistema".
 *
 * Privacidade: o contrato NÃO inclui senhas, chave de produto, nome de usuário,
 * números de série nem endereços MAC.
 */

export type Reading<T> = { status: "available"; value: T } | { status: "unavailable"; reason: string };

/** `real` = lido do Windows; `demo` = fictício; `none` = nada foi coletado. */
export type DataSource = "real" | "demo" | "none";

export interface WindowsInfo {
  productName: string;
  edition: string | null;
  /** Ex.: "24H2". */
  displayVersion: string | null;
  build: string | null;
  architecture: string | null;
  /** Data de instalação registrada pelo Windows (ISO 8601); uma atualização de versão pode renová-la. */
  installDate: string | null;
}

export interface CpuInfo {
  name: string;
  physicalCores: number | null;
  logicalCores: number | null;
  baseClockMhz: number | null;
}

export interface MemoryInfo {
  totalBytes: number;
  availableBytes: number | null;
}

export interface MotherboardInfo {
  manufacturer: string | null;
  product: string | null;
}

export type DiskMediaType = "HDD" | "SSD" | "Desconhecido";

export interface PhysicalDisk {
  id: string;
  model: string | null;
  mediaType: DiskMediaType;
  /** Ex.: "NVMe", "SATA", "USB". */
  busType: string | null;
  sizeBytes: number;
}

export interface Volume {
  /** Ex.: "C:\". */
  mountPoint: string;
  label: string | null;
  fileSystem: string | null;
  totalBytes: number;
  freeBytes: number;
  isSystem: boolean;
}

export type NetworkKind = "ethernet" | "wifi" | "virtual" | "outro";

export interface NetworkInterface {
  name: string;
  kind: NetworkKind;
  connected: boolean | null;
  /** Endereços IPv4 locais atribuídos ao adaptador. */
  ipv4: string[];
}

export interface PrivilegeInfo {
  /** O processo do app está rodando com privilégios de administrador? */
  isElevated: boolean;
}

export interface GpuInfo {
  name: string;
  driverVersion: string | null;
  /** `null` = não informado (ex.: memória de vídeo compartilhada). */
  vramBytes: number | null;
}

export interface UptimeInfo {
  seconds: number;
  /** Momento da inicialização (ISO 8601). */
  bootedAt: string;
}

export interface BatteryInfo {
  /** 0–100; `null` = não informado. */
  percent: number | null;
  onAc: boolean | null;
  charging: boolean | null;
  remainingMinutes: number | null;
}

export interface SystemSnapshot {
  source: DataSource;
  /** Data/hora da coleta (ISO 8601). */
  collectedAt: string;
  windows: Reading<WindowsInfo>;
  cpu: Reading<CpuInfo>;
  memory: Reading<MemoryInfo>;
  motherboard: Reading<MotherboardInfo>;
  disks: Reading<PhysicalDisk[]>;
  volumes: Reading<Volume[]>;
  network: Reading<NetworkInterface[]>;
  computerName: Reading<string>;
  privileges: Reading<PrivilegeInfo>;
  gpu: Reading<GpuInfo[]>;
  uptime: Reading<UptimeInfo>;
  battery: Reading<BatteryInfo>;
}

export type SystemCategory = Exclude<keyof SystemSnapshot, "source" | "collectedAt">;
