/**
 * C2 — validação da resposta do backend. O objeto é reconstruído só com os campos conhecidos: qualquer
 * campo extra (ex.: uma senha ou chave de recuperação enviada por engano) nunca chega à interface.
 * Formato incoerente descarta a leitura inteira.
 */
import type { BitlockerReport, BitlockerVolume, Conversion, LockState, Protection, ProtectorType } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const PROTECTIONS: readonly Protection[] = ["on", "off", "unknown"];
const CONVERSIONS: readonly Conversion[] = ["decrypted", "encrypted", "encrypting", "decrypting", "encrypting-paused", "decrypting-paused", "unknown"];
const LOCKS: readonly LockState[] = ["unlocked", "locked"];
export const PROTECTOR_TYPES: readonly ProtectorType[] = [
  "tpm", "external-key", "recovery-password", "tpm-pin", "tpm-key", "tpm-pin-key", "public-key", "password", "tpm-certificate", "cng", "unknown",
];

function volume(v: unknown): BitlockerVolume | null {
  if (!isObj(v) || typeof v.drive !== "string" || !/^[A-Z]:$/.test(v.drive)) return null;
  const protection = PROTECTIONS.find((p) => p === v.protection);
  const conversion = CONVERSIONS.find((c) => c === v.conversion);
  if (!protection || !conversion) return null;
  if (!(v.percent === null || (nonNegInt(v.percent) && v.percent <= 100))) return null;
  if (!(v.method === null || (typeof v.method === "string" && v.method.trim() !== ""))) return null;
  const lock = v.lock === null ? null : (LOCKS.find((l) => l === v.lock) ?? undefined);
  if (lock === undefined) return null;
  if (!Array.isArray(v.protectors)) return null;
  const protectors = v.protectors.map((p) => PROTECTOR_TYPES.find((t) => t === p));
  if (protectors.some((p) => p === undefined)) return null;
  // Coerência: sem criptografia não há protetores de chave em uso nem método; protegido exige estar criptografado.
  if (conversion === "decrypted" && (protection === "on" || v.method !== null)) return null;
  if (protection === "on" && conversion === "decrypted") return null;
  return { drive: v.drive, protection, conversion, percent: v.percent, method: v.method, lock, protectors: protectors as ProtectorType[] };
}

export function parseBitlockerReport(v: unknown): BitlockerReport | null {
  if (!isObj(v) || !nonNegInt(v.readAtMs) || !nonNegInt(v.failed) || !Array.isArray(v.volumes)) return null;
  if (!(v.computer === null || (typeof v.computer === "string" && v.computer.trim() !== ""))) return null;
  const volumes = v.volumes.map(volume);
  if (volumes.some((x) => x === null)) return null;
  const list = volumes as BitlockerVolume[];
  if (new Set(list.map((x) => x.drive)).size !== list.length) return null;
  return { readAtMs: v.readAtMs, computer: v.computer, volumes: list, failed: v.failed };
}
