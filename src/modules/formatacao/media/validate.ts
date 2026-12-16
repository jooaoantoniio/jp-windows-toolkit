/**
 * A2 — validação das respostas do backend. Os objetos são reconstruídos só com
 * os campos conhecidos. Qualquer formato inesperado é tratado como erro: a lista
 * de dispositivos nunca é exibida parcialmente ou "corrigida".
 */
import type { IsoInfo, MediaDevice, MediaListing, MediaVolume } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const optStr = (v: unknown): v is string | null => v === null || typeof v === "string";
/** Identificador: null (não disponível) ou texto não vazio, sem espaços nas pontas, até 512 caracteres. */
const optId = (v: unknown): v is string | null =>
  v === null || (typeof v === "string" && v.length > 0 && v.length <= 512 && v.trim() === v);
const strArray =(v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const FORMATS = ["ISO 9660 + UDF", "UDF", "ISO 9660"] as const;
const LETTER = /^[A-Z]:$/;

export function parseIsoInfo(v: unknown): IsoInfo | null {
  if (!isObj(v)) return null;
  const format = FORMATS.find((f) => f === v.format);
  if (typeof v.fileName !== "string" || !v.fileName || !nonNegInt(v.sizeBytes) || !format) return null;
  if (!optStr(v.volumeLabel) || !(v.drive === null || (typeof v.drive === "string" && LETTER.test(v.drive)))) return null;
  return { fileName: v.fileName, sizeBytes: v.sizeBytes, format, volumeLabel: v.volumeLabel, drive: v.drive as string | null };
}

function parseVolume(v: unknown): MediaVolume | null {
  if (!isObj(v) || typeof v.letter !== "string" || !LETTER.test(v.letter)) return null;
  if (!optStr(v.label) || !optStr(v.fileSystem) || !nonNegInt(v.totalBytes) || !nonNegInt(v.freeBytes)) return null;
  if (v.freeBytes > v.totalBytes) return null;
  return { letter: v.letter, label: v.label, fileSystem: v.fileSystem, totalBytes: v.totalBytes, freeBytes: v.freeBytes };
}

function parseDevice(v: unknown): MediaDevice | null {
  if (!isObj(v) || !nonNegInt(v.number) || !optStr(v.model) || !nonNegInt(v.sizeBytes) || !optStr(v.bus)) return null;
  if (!(v.removable === null || typeof v.removable === "boolean")) return null;
  if (!optId(v.serialNumber) || !optId(v.pnpId)) return null;
  if (typeof v.isSystemDisk !== "boolean" || typeof v.holdsIso !== "boolean" || typeof v.eligible !== "boolean") return null;
  if (!strArray(v.reasons) || !strArray(v.warnings) || !Array.isArray(v.volumes)) return null;
  const volumes = v.volumes.map(parseVolume);
  if (volumes.some((x) => x === null)) return null;
  // Coerência: elegível ⇔ sem motivos; disco do sistema/da ISO nunca elegível.
  if (v.eligible !== (v.reasons.length === 0)) return null;
  if (v.eligible && (v.isSystemDisk || v.holdsIso)) return null;
  return {
    number: v.number,
    model: v.model,
    sizeBytes: v.sizeBytes,
    bus: v.bus,
    removable: v.removable as boolean | null,
    serialNumber: v.serialNumber,
    pnpId: v.pnpId,
    volumes: volumes as MediaVolume[],
    isSystemDisk: v.isSystemDisk,
    holdsIso: v.holdsIso,
    eligible: v.eligible,
    reasons: [...v.reasons],
    warnings: [...v.warnings],
  };
}

export function parseMediaListing(v: unknown): MediaListing | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !Array.isArray(v.devices)) return null;
  if (!(v.systemDisk === null || nonNegInt(v.systemDisk)) || !(v.isoDisk === null || nonNegInt(v.isoDisk))) return null;
  const devices = v.devices.map(parseDevice);
  if (devices.some((d) => d === null)) return null;
  const list = devices as MediaDevice[];
  if (new Set(list.map((d) => d.number)).size !== list.length) return null;
  return { readAtMs: v.readAtMs, systemDisk: v.systemDisk as number | null, isoDisk: v.isoDisk as number | null, devices: list };
}
