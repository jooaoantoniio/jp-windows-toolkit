/**
 * Validação da resposta de `get_system_snapshot`.
 *
 * Cada categoria é validada separadamente. Os objetos são RECONSTRUÍDOS só com
 * os campos conhecidos: campos extras (ex.: um número de série enviado por
 * engano) nunca chegam à interface. Categoria malformada vira "indisponível".
 */
import type {
  CpuInfo,
  DiskMediaType,
  MemoryInfo,
  MotherboardInfo,
  NetworkInterface,
  NetworkKind,
  PhysicalDisk,
  PrivilegeInfo,
  Reading,
  SystemSnapshot,
  Volume,
  WindowsInfo,
} from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const optStr = (v: unknown): string | null | undefined => (v === null || v === undefined ? null : str(v) ?? undefined);
const nonNeg = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const optNum = (v: unknown): number | null | undefined => (v === null || v === undefined ? null : nonNeg(v) ?? undefined);

const INVALID = "Resposta inválida do backend para esta categoria.";

/** Valida o envelope { status, value | reason } e aplica `parse` ao valor. */
function reading<T>(raw: unknown, parse: (v: unknown) => T | null): Reading<T> {
  if (!isObj(raw)) return { status: "unavailable", reason: INVALID };
  if (raw.status === "unavailable") {
    return { status: "unavailable", reason: str(raw.reason) ?? "Indisponível." };
  }
  if (raw.status === "available") {
    const value = parse(raw.value);
    if (value !== null) return { status: "available", value };
  }
  return { status: "unavailable", reason: INVALID };
}

function windows(v: unknown): WindowsInfo | null {
  if (!isObj(v)) return null;
  const productName = str(v.productName);
  const edition = optStr(v.edition);
  const displayVersion = optStr(v.displayVersion);
  const build = optStr(v.build);
  const architecture = optStr(v.architecture);
  if (!productName || [edition, displayVersion, build, architecture].includes(undefined)) return null;
  // `undefined` (tipo errado) já foi descartado; `null` (não informado) é mantido.
  return {
    productName,
    edition: edition as string | null,
    displayVersion: displayVersion as string | null,
    build: build as string | null,
    architecture: architecture as string | null,
  };
}

function cpu(v: unknown): CpuInfo | null {
  if (!isObj(v)) return null;
  const name = str(v.name);
  const physicalCores = optNum(v.physicalCores);
  const logicalCores = optNum(v.logicalCores);
  const baseClockMhz = optNum(v.baseClockMhz);
  if (!name || [physicalCores, logicalCores, baseClockMhz].includes(undefined)) return null;
  return {
    name,
    physicalCores: physicalCores as number | null,
    logicalCores: logicalCores as number | null,
    baseClockMhz: baseClockMhz as number | null,
  };
}

function memory(v: unknown): MemoryInfo | null {
  if (!isObj(v)) return null;
  const totalBytes = nonNeg(v.totalBytes);
  const availableBytes = optNum(v.availableBytes);
  if (!totalBytes || availableBytes === undefined) return null;
  if (availableBytes !== null && availableBytes > totalBytes) return null;
  return { totalBytes, availableBytes };
}

function motherboard(v: unknown): MotherboardInfo | null {
  if (!isObj(v)) return null;
  const manufacturer = optStr(v.manufacturer);
  const product = optStr(v.product);
  if (manufacturer === undefined || product === undefined || (manufacturer === null && product === null)) return null;
  return { manufacturer, product };
}

const MEDIA: readonly DiskMediaType[] = ["HDD", "SSD", "Desconhecido"];

function disk(v: unknown): PhysicalDisk | null {
  if (!isObj(v)) return null;
  const id = str(v.id);
  const model = optStr(v.model);
  const busType = optStr(v.busType);
  const sizeBytes = nonNeg(v.sizeBytes);
  const mediaType = MEDIA.find((m) => m === v.mediaType);
  if (!id || model === undefined || busType === undefined || !sizeBytes || !mediaType) return null;
  return { id, model, mediaType, busType, sizeBytes };
}

function volume(v: unknown): Volume | null {
  if (!isObj(v)) return null;
  const mountPoint = str(v.mountPoint);
  const label = optStr(v.label);
  const fileSystem = optStr(v.fileSystem);
  const totalBytes = nonNeg(v.totalBytes);
  const freeBytes = nonNeg(v.freeBytes);
  if (!mountPoint || !/^[A-Z]:\\$/.test(mountPoint) || label === undefined || fileSystem === undefined) return null;
  if (!totalBytes || freeBytes === null || freeBytes > totalBytes || typeof v.isSystem !== "boolean") return null;
  return { mountPoint, label, fileSystem, totalBytes, freeBytes, isSystem: v.isSystem };
}

const KINDS: readonly NetworkKind[] = ["ethernet", "wifi", "virtual", "outro"];
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

function nic(v: unknown): NetworkInterface | null {
  if (!isObj(v)) return null;
  const name = str(v.name);
  const kind = KINDS.find((k) => k === v.kind);
  const connected = v.connected === null || typeof v.connected === "boolean" ? (v.connected as boolean | null) : undefined;
  if (!name || !kind || connected === undefined || !Array.isArray(v.ipv4)) return null;
  if (!v.ipv4.every((ip) => typeof ip === "string" && IPV4.test(ip))) return null;
  return { name, kind, connected, ipv4: [...(v.ipv4 as string[])] };
}

/** Lista: um item inválido invalida a categoria (melhor indisponível do que incompleto sem aviso). */
function list<T>(parse: (v: unknown) => T | null) {
  return (v: unknown): T[] | null => {
    if (!Array.isArray(v)) return null;
    const out = v.map(parse);
    return out.every((x): x is T => x !== null) ? out : null;
  };
}

function privileges(v: unknown): PrivilegeInfo | null {
  return isObj(v) && typeof v.isElevated === "boolean" ? { isElevated: v.isElevated } : null;
}

/** Converte a resposta bruta do backend em `SystemSnapshot` (fonte "real"). */
export function parseSystemSnapshot(raw: unknown): SystemSnapshot {
  const r = isObj(raw) ? raw : {};
  const ms = nonNeg(r.collectedAtMs);
  return {
    source: "real",
    collectedAt: new Date(ms ?? Date.now()).toISOString(),
    windows: reading(r.windows, windows),
    cpu: reading(r.cpu, cpu),
    memory: reading(r.memory, memory),
    motherboard: reading(r.motherboard, motherboard),
    disks: reading(r.disks, list(disk)),
    volumes: reading(r.volumes, list(volume)),
    network: reading(r.network, list(nic)),
    computerName: reading(r.computerName, str),
    privileges: reading(r.privileges, privileges),
  };
}
