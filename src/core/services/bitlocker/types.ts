/** C2 — formatos recebidos do backend (ver `src-tauri/src/bitlocker/mod.rs`). Nunca há senhas nem chaves. */

export type Protection = "on" | "off" | "unknown";
export type Conversion = "decrypted" | "encrypted" | "encrypting" | "decrypting" | "encrypting-paused" | "decrypting-paused" | "unknown";
export type LockState = "unlocked" | "locked";
/** Somente o TIPO do protetor — o valor (senha, chave) nunca é lido. */
export type ProtectorType =
  | "tpm"
  | "external-key"
  | "recovery-password"
  | "tpm-pin"
  | "tpm-key"
  | "tpm-pin-key"
  | "public-key"
  | "password"
  | "tpm-certificate"
  | "cng"
  | "unknown";

export interface BitlockerVolume {
  /** Ex.: "C:". */
  drive: string;
  protection: Protection;
  conversion: Conversion;
  /** 0–100, quando informado. */
  percent: number | null;
  /** Ex.: "XTS-AES-256". */
  method: string | null;
  lock: LockState | null;
  protectors: ProtectorType[];
}

export interface BitlockerReport {
  readAtMs: number;
  computer: string | null;
  volumes: BitlockerVolume[];
  /** Unidades listadas pelo Windows cujo estado não pôde ser lido. */
  failed: number;
}
